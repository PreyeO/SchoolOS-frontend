// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { RESULT_SUBMISSION_ENDPOINTS } from "@/lib/api/endpoints";
import { apiUrl, server } from "@/test/msw/server";

import { excludeSubmissions, getSubmissionStatusCounts } from "./use-review-queue";

describe("excludeSubmissions", () => {
  it("takes each excluded submission off its own status, never below zero", () => {
    const counts = { submitted: 5, rejected: 1, draft: 4, approved: 10 };
    expect(
      excludeSubmissions(counts, [{ status: "submitted" }, { status: "submitted" }, { status: "draft" }, { status: "rejected" }, { status: "rejected" }]),
    ).toEqual({ submitted: 3, rejected: 0, draft: 3, approved: 10 });
  });
});

describe("getSubmissionStatusCounts", () => {
  // SPNPSS: two subjects deactivated after scores were entered. They no longer
  // block publishing, so the dashboard mustn't say they're waiting on anyone.
  it("leaves deactivated subjects' submissions out of every status count", async () => {
    const byStatus: Record<string, number> = { submitted: 5, rejected: 0, draft: 6, approved: 20 };
    const agricRows = [
      { id: "a1", subject: "agric", status: "submitted" },
      { id: "a2", subject: "agric", status: "draft" },
    ];
    server.use(
      http.get(apiUrl(RESULT_SUBMISSION_ENDPOINTS.LIST()), ({ request }) => {
        const p = new URL(request.url).searchParams;
        if (p.get("subject") === "agric") {
          return HttpResponse.json({ count: agricRows.length, next: null, previous: null, results: agricRows });
        }
        return HttpResponse.json({ count: byStatus[p.get("status") ?? ""] ?? 0, next: null, previous: null, results: [] });
      }),
    );

    await expect(getSubmissionStatusCounts("term-1", ["agric"])).resolves.toEqual({
      submitted: 4,
      rejected: 0,
      draft: 5,
      approved: 20,
    });
  });

  it("is the plain server count when nothing is deactivated", async () => {
    server.use(
      http.get(apiUrl(RESULT_SUBMISSION_ENDPOINTS.LIST()), () =>
        HttpResponse.json({ count: 3, next: null, previous: null, results: [] }),
      ),
    );
    await expect(getSubmissionStatusCounts("term-1")).resolves.toEqual({ submitted: 3, rejected: 3, draft: 3, approved: 3 });
  });
});
