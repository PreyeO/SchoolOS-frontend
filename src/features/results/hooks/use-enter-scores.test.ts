// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { SCORE_ENDPOINTS } from "@/lib/api/endpoints";
import { score } from "@/test/fixtures";
import { apiUrl, server } from "@/test/msw/server";

import { getScores } from "../api/results-api";
import type { BulkScoreEntryPayload, Score } from "../types";
import { mergeSavedScores, registerScoreEntryDefaults, SCORE_ENTRY_MUTATION_KEY } from "./use-enter-scores";
import { SCORES_QUERY_KEY } from "./use-scores";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const SHEET = { class_arm_id: "arm-1", subject_id: "maths", academic_period_id: "term-1" };

describe("mergeSavedScores", () => {
  it("replaces re-saved rows and appends new ones", () => {
    const cached = { scores: [score("s1", "ca1", "8"), score("s2", "ca1", "9")], total: 2 };
    const merged = mergeSavedScores(cached, [score("s1", "ca1", "12"), score("s3", "ca1", "10")]);

    expect(merged.scores.map((s) => `${s.student.id}:${s.score_obtained}`)).toEqual(["s1:12", "s2:9", "s3:10"]);
    expect(merged.total).toBe(3);
  });

  it("keeps the same student's other assessments apart", () => {
    const cached = { scores: [score("s1", "ca1", "8")], total: 1 };
    const merged = mergeSavedScores(cached, [score("s1", "ca2", "11")]);
    expect(merged.scores).toHaveLength(2);
  });
});

describe("saving scores", () => {
  // The reported bug: "Saved 8 scores." while the screen still said "8 unsaved
  // changes", because the cached sheet only changed once a refetch landed.
  it("updates the cached sheet the moment the save succeeds, before any refetch", async () => {
    const saved = [score("s1", "ca1", "12"), score("s2", "ca1", "10")];
    server.use(
      http.post(apiUrl(SCORE_ENDPOINTS.BULK_ENTER()), () => HttpResponse.json({ applied: saved, skipped: [] })),
      // A refetch that never finishes, like a slow school connection.
      http.get(apiUrl(SCORE_ENDPOINTS.LIST()), () => new Promise<Response>(() => {})),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    registerScoreEntryDefaults(client);
    const key = [...SCORES_QUERY_KEY, SHEET];
    client.setQueryData(key, { scores: [score("s1", "ca1", "8")], total: 1 });

    const payload: BulkScoreEntryPayload = {
      ...SHEET,
      entries: [
        { student_id: "s1", grade_component_id: "ca1", score: 12, marked_at: "2026-12-04T10:00:00Z" },
        { student_id: "s2", grade_component_id: "ca1", score: 10, marked_at: "2026-12-04T10:00:00Z" },
      ],
    };
    await client.getMutationCache().build(client, { mutationKey: SCORE_ENTRY_MUTATION_KEY }).execute(payload);

    const cached = client.getQueryData<{ scores: Score[] }>(key);
    expect(cached?.scores.map((s) => `${s.student.id}:${s.score_obtained}`)).toEqual(["s1:12", "s2:10"]);
    // Still refreshed from the server afterwards; it just isn't needed to
    // clear "unsaved".
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });
});

describe("getScores", () => {
  // A class of 35 with three assessments is 105 rows. The backend pages at
  // 100 and lists newest first, so a single page dropped the oldest scores.
  it("reads every page, not just the first 100 rows", async () => {
    const all = Array.from({ length: 105 }, (_, i) => score(`s${i}`, "ca1", "10"));
    server.use(
      http.get(apiUrl(SCORE_ENDPOINTS.LIST()), ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page") ?? 1);
        const results = all.slice((page - 1) * 100, page * 100);
        return HttpResponse.json({ count: all.length, next: page * 100 < all.length ? "more" : null, previous: null, results });
      }),
    );

    const { scores, total } = await getScores(SHEET);
    expect(scores).toHaveLength(105);
    expect(total).toBe(105);
  });
});
