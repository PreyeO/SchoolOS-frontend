"use client";

import { useMutation, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { getErrorMessage } from "@/lib/api/get-error-message";
import { useAuthStore } from "@/stores/auth-store";

import { bulkClearScores } from "../api/results-api";
import { readScoreDraft, scoreDraftKey, writeScoreDraft, clearScoreDraft } from "../lib/score-draft-storage";
import type { BulkScoreClearPayload, BulkScoreClearResponse, Score, ScoreClearItem } from "../types";

import { SCORES_QUERY_KEY } from "./use-scores";

// Removes the cleared cells from a cached sheet, matched on student and
// assessment. Exported for testing.
export function removeClearedScores(
  cached: { scores: Score[]; total: number },
  cleared: ScoreClearItem[],
): { scores: Score[]; total: number } {
  const gone = new Set(cleared.map((c) => `${c.student_id}|${c.grade_component_id}`));
  const scores = cached.scores.filter((s) => !gone.has(`${s.student.id}|${s.grade_component}`));
  return { scores, total: cached.total - (cached.scores.length - scores.length) };
}

// A skipped cell kept its score because a newer one was entered after this
// clear. The device draft still holds "" for it, and seeding a stored ""
// over the server's score would show it as a pending clear again — one Save
// away from erasing the newer mark. So drop those "" entries from storage.
// The open screen, if any, does the same to its in-memory draft (see
// useScoreDraft).
function forgetSkippedClears(payload: BulkScoreClearPayload, skipped: ScoreClearItem[]): void {
  if (skipped.length === 0) return;
  const membershipId = useAuthStore.getState().claims?.membership_id ?? null;
  const byComponent = new Map<string, Set<string>>();
  skipped.forEach((s) => {
    byComponent.set(s.grade_component_id, (byComponent.get(s.grade_component_id) ?? new Set()).add(s.student_id));
  });
  byComponent.forEach((studentIds, componentId) => {
    const key = scoreDraftKey(payload.class_arm_id, payload.subject_id, payload.academic_period_id, componentId);
    const stored = readScoreDraft(membershipId, key);
    if (!stored) return;
    const kept = Object.fromEntries(
      Object.entries(stored).filter(([sid, value]) => !(studentIds.has(sid) && value.trim() === "")),
    );
    if (Object.keys(kept).length === 0) clearScoreDraft(membershipId, key);
    else writeScoreDraft(membershipId, key, kept);
  });
}

// On the offline queue, exactly like bulk-enter, and for the same reason: a
// teacher clearing a box is part of the same Save as typing one. The server's
// tombstones make ordering safe — a clear and an enter for the same cell are
// decided by their client timestamps, not by which request lands first.
//
// As with bulk-enter, everything that must happen after a resumed (rehydrated)
// mutation lives on these defaults, never in the component.
export const SCORE_CLEAR_MUTATION_KEY = ["results", "bulk-clear"] as const;

export function registerScoreClearDefaults(queryClient: QueryClient): void {
  queryClient.setMutationDefaults<BulkScoreClearResponse, Error, BulkScoreClearPayload>(
    SCORE_CLEAR_MUTATION_KEY,
    {
      mutationFn: (payload) => bulkClearScores(payload),

      onSuccess: (result, payload) => {
        // Drop the cleared rows from the cached sheet now, for the same reason
        // bulk-enter merges its rows: "unsaved" is judged against this cache,
        // and a stale copy would show the old score as still needing a clear.
        if (result.cleared.length > 0) {
          queryClient.setQueryData<{ scores: Score[]; total: number }>(
            [
              ...SCORES_QUERY_KEY,
              {
                class_arm_id: payload.class_arm_id,
                subject_id: payload.subject_id,
                academic_period_id: payload.academic_period_id,
              },
            ],
            (cached) => (cached ? removeClearedScores(cached, result.cleared) : cached),
          );
        }
        forgetSkippedClears(payload, result.skipped);

        // Totals, grades and the review row all move with it.
        queryClient.invalidateQueries({ queryKey: ["results"] });

        const removed = result.cleared.length;
        if (result.skipped.length > 0) {
          const reasons = Array.from(new Set(result.skipped.map((s) => s.reason))).join("; ");
          toast.warning(
            `Removed ${removed}. ${result.skipped.length} kept: ${reasons}.`,
          );
          return;
        }
        toast.success(`Removed ${removed} score${removed === 1 ? "" : "s"}.`);
      },

      // Refused wholesale (approved since, or not this teacher's subject). The
      // draft keeps its empty boxes, and useLastScoreRejection shows it.
      onError: (error) => {
        toast.error(getErrorMessage(error));
      },
    },
  );
}

export function useClearScores() {
  return useMutation<BulkScoreClearResponse, Error, BulkScoreClearPayload>({
    mutationKey: SCORE_CLEAR_MUTATION_KEY,
  });
}
