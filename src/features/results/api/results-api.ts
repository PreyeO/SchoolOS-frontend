import { apiClient } from "@/lib/api/client";
import { RESULT_SUBMISSION_ENDPOINTS, SCORE_ENDPOINTS } from "@/lib/api/endpoints";
import type { PaginatedResponse } from "@/lib/api/types";

import type {
  BulkScoreClearPayload,
  BulkScoreClearResponse,
  BulkScoreEntryPayload,
  BulkScoreEntryResponse,
  ResultSubmission,
  Score,
  ScoreFilters,
} from "../types";

// Every score already recorded for one (arm, subject, term) — across all grade
// components, not just the one being entered. page_size=100 (the backend max)
// covers a 30-student class over three components with room to spare; the caller
// reports the overflow rather than silently truncating a grid.
// Every score for one class × subject × term, all pages.
//
// Was a single page of 100, which silently capped a subject at 100 score rows:
// one per student PER assessment, so a class of 35 with CA 1, CA 2 and an exam
// is already 105. The backend orders -created_at, so the OLDEST scores fell
// off: their boxes showed empty though saved, the per-assessment counts and the
// submit warning undercounted, re-saving one of them looked unsaved forever
// (the screen never saw the saved copy), and the admin's review dialog showed
// an incomplete sheet before Approve. 100 is the backend's max_page_size.
export async function getScores(
  filters: ScoreFilters,
): Promise<{ scores: Score[]; total: number }> {
  const scores: Score[] = [];
  let page = 1;
  let total = 0;
  for (;;) {
    const { data } = await apiClient.get<PaginatedResponse<Score>>(SCORE_ENDPOINTS.LIST(), {
      params: { ...filters, page_size: 100, page },
    });
    scores.push(...data.results);
    total = data.count;
    if (!data.next || data.results.length === 0) break;
    page += 1;
  }
  return { scores, total };
}

// Upserts on (student, subject, academic_period, grade_component), so a partial
// payload — just the component being entered — is safe to send and safe to
// replay. Returns 200 with `skipped` for entries that lost last-write-wins; a
// 400 means the whole batch was refused, which is how the APPROVED lock reads.
export async function bulkEnterScores(
  payload: BulkScoreEntryPayload,
): Promise<BulkScoreEntryResponse> {
  const { data } = await apiClient.post<BulkScoreEntryResponse>(
    SCORE_ENDPOINTS.BULK_ENTER(),
    payload,
  );
  return data;
}

// Deletes score cells (one or a whole column — same call). Safe to replay: a
// repeat still reports the cell as cleared. Same gates as bulk-enter: the
// assigned teacher only, and a 400 for the whole batch once approved.
export async function bulkClearScores(
  payload: BulkScoreClearPayload,
): Promise<BulkScoreClearResponse> {
  const { data } = await apiClient.post<BulkScoreClearResponse>(
    SCORE_ENDPOINTS.BULK_CLEAR(),
    payload,
  );
  return data;
}

// The review row for one (arm, subject, term). The backend creates it lazily on
// first score entry, so this legitimately returns nothing before any score
// exists — treat "no row" as DRAFT rather than an error.
//
// Filter keys are the bare FK names (class_arm, subject, academic_period), not
// the *_id form the score filters use — they're plain filterset_fields.
export async function getSubmission(filters: ScoreFilters): Promise<ResultSubmission | null> {
  const { data } = await apiClient.get<PaginatedResponse<ResultSubmission>>(
    RESULT_SUBMISSION_ENDPOINTS.LIST(),
    {
      params: {
        class_arm: filters.class_arm_id,
        subject: filters.subject_id,
        academic_period: filters.academic_period_id,
      },
    },
  );
  return data.results[0] ?? null;
}
