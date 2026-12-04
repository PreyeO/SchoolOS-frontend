"use client";

import { useMutation, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { getErrorMessage } from "@/lib/api/get-error-message";

import { bulkEnterScores } from "../api/results-api";
import type { BulkScoreEntryPayload, BulkScoreEntryResponse, Score } from "../types";

import { SCORES_QUERY_KEY } from "./use-scores";

// Replaces each saved row in the cached sheet, matched on student and
// assessment (the backend's own upsert key within one sheet), and appends
// rows that are new. Exported for testing.
export function mergeSavedScores(
  cached: { scores: Score[]; total: number },
  saved: Score[],
): { scores: Score[]; total: number } {
  const keyOf = (s: Score) => `${s.student.id}|${s.grade_component}`;
  const savedByKey = new Map(saved.map((s) => [keyOf(s), s]));
  const scores = cached.scores.map((s) => {
    const replacement = savedByKey.get(keyOf(s));
    if (replacement) savedByKey.delete(keyOf(s));
    return replacement ?? s;
  });
  const added = [...savedByKey.values()];
  return { scores: [...scores, ...added], total: cached.total + added.length };
}

// A paused mutation is persisted as its key plus its variables — never its
// callbacks. When the app reloads, the rehydrated entry runs from these defaults
// alone, so everything that must happen on success or failure lives here rather
// than in the component's useMutation options. The same distinction caused a
// real bug in attendance: with only mutationFn registered, a resumed batch
// posted fine but never invalidated, leaving pre-sync data on screen.
export const SCORE_ENTRY_MUTATION_KEY = ["results", "bulk-enter"] as const;

export function registerScoreEntryDefaults(queryClient: QueryClient): void {
  queryClient.setMutationDefaults<BulkScoreEntryResponse, Error, BulkScoreEntryPayload>(
    SCORE_ENTRY_MUTATION_KEY,
    {
      mutationFn: (payload) => bulkEnterScores(payload),

      onSuccess: (result, payload) => {
        // Put the saved rows into this sheet's cached scores NOW. The screen
        // decides "unsaved" by comparing what's typed against the cached
        // scores, and invalidating alone left them stale until the refetch
        // landed: seconds on a school connection, during which "Saved 8
        // scores." sat above "8 unsaved changes" and the submit bar told the
        // teacher to save again. The response rows are the same ScoreSerializer
        // shape as the list.
        if (result.applied.length > 0) {
          queryClient.setQueryData<{ scores: Score[]; total: number }>(
            [
              ...SCORES_QUERY_KEY,
              {
                class_arm_id: payload.class_arm_id,
                subject_id: payload.subject_id,
                academic_period_id: payload.academic_period_id,
              },
            ],
            (cached) => (cached ? mergeSavedScores(cached, result.applied) : cached),
          );
        }

        // Then refetch as before: entering scores also moves the submission
        // row (the backend creates it on first entry), and the server stays
        // the source of truth.
        queryClient.invalidateQueries({ queryKey: ["results"] });

        if (result.skipped.length > 0) {
          toast.warning(
            `Saved ${result.applied.length}. ${result.skipped.length} skipped — a newer score already exists.`,
          );
          return;
        }
        toast.success(
          `Saved ${result.applied.length} score${result.applied.length === 1 ? "" : "s"}.`,
        );
      },

      onError: (error) => {
        // Unlike attendance, this can fail *wholesale*: the backend refuses the
        // entire batch if the subject was approved between entry and sync. The
        // draft is deliberately not cleared anywhere on this path, so the scores
        // stay on the device and the teacher still has them to re-enter or
        // escalate. See useLastScoreRejection, which surfaces it durably.
        toast.error(getErrorMessage(error));
      },
    },
  );
}

// Deliberately thin: everything behavioural is on the defaults above, so a batch
// saved in this tab and one resumed from storage behave identically.
export function useEnterScores() {
  return useMutation<BulkScoreEntryResponse, Error, BulkScoreEntryPayload>({
    mutationKey: SCORE_ENTRY_MUTATION_KEY,
  });
}
