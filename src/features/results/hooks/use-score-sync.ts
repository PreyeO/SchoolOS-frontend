"use client";

import { useMutationState, type Mutation } from "@tanstack/react-query";

import { SCORE_CLEAR_MUTATION_KEY } from "./use-clear-scores";
import { SCORE_ENTRY_MUTATION_KEY } from "./use-enter-scores";
import type { BulkScoreClearPayload, BulkScoreEntryPayload, BulkScoreEntryResponse } from "../types";

// Derived from TanStack's own mutation state rather than a parallel store: the
// queue *is* the set of paused/pending score batches, so a second source of
// truth could only ever disagree with it.

// A score write on the queue: either a save (bulk-enter) or a clear
// (bulk-clear). Both change what a column holds, so everything below that asks
// "what is still on its way" has to read both.
type ScoreWrite =
  | { kind: "enter"; payload: BulkScoreEntryPayload | undefined }
  | { kind: "clear"; payload: BulkScoreClearPayload | undefined };

function sameKey(a: readonly unknown[] | undefined, b: readonly unknown[]): boolean {
  return !!a && a.length === b.length && a.every((part, i) => part === b[i]);
}

// The shape useMutationState hands its filters and select.
type AnyMutation = Mutation<unknown, Error, unknown, unknown>;

function isScoreWrite(mutation: AnyMutation): boolean {
  const key = mutation.options.mutationKey;
  return sameKey(key, SCORE_ENTRY_MUTATION_KEY) || sameKey(key, SCORE_CLEAR_MUTATION_KEY);
}

function toScoreWrite(mutation: AnyMutation): ScoreWrite {
  return sameKey(mutation.options.mutationKey, SCORE_CLEAR_MUTATION_KEY)
    ? { kind: "clear", payload: mutation.state.variables as BulkScoreClearPayload | undefined }
    : { kind: "enter", payload: mutation.state.variables as BulkScoreEntryPayload | undefined };
}

// Entries already handed to the queue but not yet accepted, for one column.
// Without this, an offline save never "takes": the server copy can't change with
// no network, so every queued score stays in `changed` and the sheet insists it
// has unsaved work no matter how often it's saved.
//
// A queued clear reads as "" — the same value an empty box holds. Batches are
// in the order they were queued, so a later save or clear of the same cell
// overwrites an earlier one, matching what the teacher last did.
export function usePendingScores(
  classArmId: string | null | undefined,
  subjectId: string | null | undefined,
  academicPeriodId: string | null | undefined,
  gradeComponentId: string | null,
): Record<string, string> {
  const writes = useMutationState({
    filters: { status: "pending", predicate: isScoreWrite },
    select: toScoreWrite,
  });

  // Not memoised: `writes` is a fresh array every render, so any dependency
  // list built from it would invalidate anyway, and this is a linear pass over a
  // handful of queued batches.
  const queued: Record<string, string> = {};
  if (!classArmId || !subjectId || !academicPeriodId || !gradeComponentId) return queued;

  writes.forEach((write) => {
    const { payload } = write;
    // Scoped to this exact column. A queued batch for another subject or
    // component says nothing about whether *this* one has unsaved work.
    if (
      !payload ||
      payload.class_arm_id !== classArmId ||
      payload.subject_id !== subjectId ||
      payload.academic_period_id !== academicPeriodId
    ) {
      return;
    }
    if (write.kind === "clear") {
      write.payload?.entries.forEach((entry) => {
        if (entry.grade_component_id === gradeComponentId) queued[entry.student_id] = "";
      });
    } else {
      write.payload?.entries.forEach((entry) => {
        if (entry.grade_component_id === gradeComponentId) queued[entry.student_id] = String(entry.score);
      });
    }
  });
  return queued;
}

export interface ScoreQueueStatus {
  pendingCount: number;
  // The moment the teacher pressed Save on the oldest unsynced batch — not when
  // it was queued for flush. Used to warn as it nears the 7-day refresh-token
  // expiry, after which it can't be synced at all.
  oldestMarkedAt: string | null;
}

export function useScoreQueue(): ScoreQueueStatus {
  const pending = useMutationState({
    filters: { status: "pending", predicate: isScoreWrite },
    select: toScoreWrite,
  });

  const markedAts = pending
    .map(({ kind, payload }) =>
      kind === "clear" ? payload?.cleared_at : payload?.entries?.[0]?.marked_at,
    )
    .filter((value): value is string => !!value)
    .sort();

  return { pendingCount: pending.length, oldestMarkedAt: markedAts[0] ?? null };
}

export interface ScoreRejection {
  id: number;
  message: string;
  entryCount: number;
  kind: "enter" | "clear";
}

// The most recent batch the server refused outright — which for scores is a real
// possibility rather than an edge case: the whole batch is rejected if the
// subject was approved between entry and sync. Clears are refused the same way.
//
// Read from the mutation cache rather than the page's own mutation instance, so
// a batch that failed in the background — while the teacher was on another
// screen, or before this page mounted — is still reported when they arrive. A
// toast alone would have vanished.
export function useLastScoreRejection(): ScoreRejection | null {
  const failures = useMutationState<ScoreRejection>({
    filters: { status: "error", predicate: isScoreWrite },
    select: (mutation) => {
      const write = toScoreWrite(mutation);
      return {
        id: mutation.state.submittedAt,
        message: (mutation.state.error as Error | null)?.message ?? "",
        entryCount: write.payload?.entries.length ?? 0,
        kind: write.kind,
      };
    },
  });

  if (failures.length === 0) return null;
  // Latest by submission time across both kinds, not cache order.
  return failures.reduce((latest, f) => (f.id > latest.id ? f : latest));
}

export type { BulkScoreEntryResponse };
