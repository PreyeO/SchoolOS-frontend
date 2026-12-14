// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SCORE_ENDPOINTS } from "@/lib/api/endpoints";
import { score, signInAs } from "@/test/fixtures";
import { apiUrl, server } from "@/test/msw/server";

import { readScoreDraft, scoreDraftKey, writeScoreDraft } from "../lib/score-draft-storage";
import type { BulkScoreClearPayload, BulkScoreClearResponse, Score } from "../types";
import { registerScoreClearDefaults, removeClearedScores, SCORE_CLEAR_MUTATION_KEY } from "./use-clear-scores";
import { SCORES_QUERY_KEY } from "./use-scores";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const SHEET = { class_arm_id: "arm-1", subject_id: "maths", academic_period_id: "term-1" };
const DRAFT_KEY = scoreDraftKey("arm-1", "maths", "term-1", "ca1");

const payload: BulkScoreClearPayload = {
  ...SHEET,
  cleared_at: "2026-12-14T10:00:00Z",
  entries: [
    { student_id: "s1", grade_component_id: "ca1" },
    { student_id: "s2", grade_component_id: "ca1" },
  ],
};

function respond(body: BulkScoreClearResponse) {
  const bodies: unknown[] = [];
  server.use(
    http.post(apiUrl(SCORE_ENDPOINTS.BULK_CLEAR()), async ({ request }) => {
      bodies.push(await request.json());
      return HttpResponse.json(body);
    }),
    // A refetch that never finishes, so the test sees the cache update alone.
    http.get(apiUrl(SCORE_ENDPOINTS.LIST()), () => new Promise<Response>(() => {})),
  );
  return bodies;
}

function run(client: QueryClient) {
  return client.getMutationCache().build(client, { mutationKey: SCORE_CLEAR_MUTATION_KEY }).execute(payload);
}

describe("removeClearedScores", () => {
  it("removes only the cleared cells, keeping the student's other assessments", () => {
    const cached = { scores: [score("s1", "ca1", "8"), score("s1", "ca2", "9"), score("s2", "ca1", "7")], total: 3 };
    const next = removeClearedScores(cached, [{ student_id: "s1", grade_component_id: "ca1" }]);
    expect(next.scores.map((s) => `${s.student.id}:${s.grade_component}`)).toEqual(["s1:ca2", "s2:ca1"]);
    expect(next.total).toBe(2);
  });
});

describe("clearing scores", () => {
  let client: QueryClient;
  const key = [...SCORES_QUERY_KEY, SHEET];

  beforeEach(() => {
    vi.clearAllMocks();
    signInAs("m1");
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    registerScoreClearDefaults(client);
    client.setQueryData(key, { scores: [score("s1", "ca1", "8"), score("s2", "ca1", "9")], total: 2 });
  });

  it("sends the tapped-at time as given and drops the cleared rows from the cache", async () => {
    const bodies = respond({ cleared: payload.entries, skipped: [] });

    await run(client);

    expect(bodies).toEqual([payload]);
    expect(client.getQueryData<{ scores: Score[] }>(key)?.scores).toEqual([]);
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(toast.success).toHaveBeenCalledWith("Removed 2 scores.");
  });

  it("keeps a score the server skipped, and stops the device draft re-clearing it", async () => {
    respond({
      cleared: [{ student_id: "s1", grade_component_id: "ca1" }],
      skipped: [{ student_id: "s2", grade_component_id: "ca1", reason: "a newer mark exists" }],
    });
    // The draft as the clear left it: both boxes emptied, plus an unrelated edit.
    writeScoreDraft("m1", DRAFT_KEY, { s1: "", s2: "", s3: "14" });

    await run(client);

    expect(client.getQueryData<{ scores: Score[] }>(key)?.scores.map((s) => s.student.id)).toEqual(["s2"]);
    // s2's "" is gone, so a later seed shows the score that won, not a
    // pending clear. s1's clear and the s3 edit are untouched.
    expect(readScoreDraft("m1", DRAFT_KEY)).toEqual({ s1: "", s3: "14" });
    expect(toast.warning).toHaveBeenCalledWith("Removed 1. 1 kept: a newer mark exists.");
  });

  it("shows the server's refusal and leaves the cache alone", async () => {
    server.use(
      http.post(apiUrl(SCORE_ENDPOINTS.BULK_CLEAR()), () =>
        HttpResponse.json({ detail: "These scores have been approved." }, { status: 400 }),
      ),
    );

    await expect(run(client)).rejects.toThrow();

    expect(toast.error).toHaveBeenCalledWith("These scores have been approved.");
    expect(client.getQueryData<{ scores: Score[] }>(key)?.scores).toHaveLength(2);
  });
});
