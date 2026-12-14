"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutationState } from "@tanstack/react-query";

import type { StudentListItem } from "@/features/students/types";

import { clearScoreDraft } from "../lib/score-draft-storage";
import { SCORE_CLEAR_MUTATION_KEY } from "./use-clear-scores";
import { useScoreDraftSync } from "./use-score-draft-sync";
import { usePendingScores } from "./use-score-sync";
import type { BulkScoreClearPayload, BulkScoreClearResponse, Score } from "../types";

export interface ScoreSheetKeys {
  classArmId: string | null | undefined;
  subjectId: string | null | undefined;
  academicPeriodId: string | null | undefined;
  gradeComponentId: string | null;
}

// The working state of one score column: saved scores as the baseline, plus
// whatever the teacher has typed since. Keyed by student id.
//
// Seeding, re-seeding when newer server data lands, and mirroring to device
// storage all live in useScoreDraftSync — see there for why those run during
// render. This hook owns editing, what counts as unsaved, and the running total.
export function useScoreDraft(
  keys: ScoreSheetKeys,
  scores: Score[] | undefined,
  students: StudentListItem[] | undefined,
  scoresUpdatedAt: number,
  // The active component's ceiling, so "unsaved" and "sendable" are decided once
  // here rather than recomputed against a different rule by the caller.
  componentMax: number,
) {
  const { draft, setDraft, ready, key, membershipId, savedForComponent } = useScoreDraftSync(
    keys,
    scores,
    students,
    scoresUpdatedAt,
  );
  const { classArmId, subjectId, academicPeriodId, gradeComponentId } = keys;

  // Scores handed to the queue but not yet accepted. A queued entry counts as
  // committed — it's on its way, and resubmitting would duplicate the work. If
  // the batch later errors it leaves this set and correctly reappears as unsaved.
  const queued = usePendingScores(classArmId, subjectId, academicPeriodId, gradeComponentId);

  // The single definition of "a number not yet with the server" — what goes to
  // bulk-enter. Empty boxes never do (the backend handoff is explicit: never
  // send 0 or null to mean cleared); those are `cleared` below. Out-of-range
  // values are held in the draft but excluded here so a slip can't be submitted.
  const changed = useMemo(
    () =>
      Object.entries(draft).filter(([studentId, value]) => {
        const trimmed = value.trim();
        if (trimmed === "") return false;
        const parsed = Number(trimmed);
        if (Number.isNaN(parsed) || parsed < 0 || parsed > componentMax) return false;
        const inFlight = queued[studentId];
        // "" is a queued clear: any number typed since is a change.
        if (inFlight !== undefined) return inFlight === "" || Number(inFlight) !== parsed;
        const existing = savedForComponent.get(studentId);
        if (!existing) return true;
        return Number(existing.score_obtained) !== parsed;
      }),
    [draft, queued, savedForComponent, componentMax],
  );

  // Students whose box was emptied while the server still holds a score — what
  // goes to bulk-clear. Only an explicit "" counts: a student with no key in
  // the draft has simply never been touched (clearAll writes "" for everyone
  // for exactly this reason). A queued clear counts as committed, like a
  // queued save; a queued save that's since been emptied is a new clear.
  const cleared = useMemo(
    () =>
      Object.entries(draft)
        .filter(([studentId, value]) => {
          if (value.trim() !== "") return false;
          const inFlight = queued[studentId];
          if (inFlight !== undefined) return inFlight !== "";
          return savedForComponent.has(studentId);
        })
        .map(([studentId]) => studentId),
    [draft, queued, savedForComponent],
  );

  // Whether the SERVER — not merely the offline queue — actually reflects
  // every entry in the draft. Deliberately NOT `changed` above: `changed`'s
  // `inFlight` branch treats a draft value as "no longer unsaved" the moment
  // it matches what was just handed to the queue, which is the right call for
  // the "unsaved" badge (a teacher shouldn't see a nag for something already
  // queued) but the wrong signal for whether the raw draft in localStorage is
  // safe to delete. A queued mutation can sit paused for hours; clearing the
  // only surviving copy of what was typed the moment it merely matched the
  // QUEUE — rather than once the server had actually accepted it — left
  // nothing to reconstruct from on a refresh while still offline: the local
  // draft was already gone, and the server's own copy genuinely hadn't moved
  // yet. The score would then vanish until back online, at which point the
  // queued mutation finally completes and invalidates ["results"] (see
  // use-enter-scores.ts's onSuccess), and the score reappears from the
  // server — exactly the reported symptom. Comparing against savedForComponent
  // instead means this only goes true once that has genuinely happened.
  //
  // An emptied box whose score the server still holds is unconfirmed too: a
  // clear queued offline must survive a refresh exactly as a typed score does.
  const unconfirmedByServer = useMemo(
    () =>
      Object.entries(draft).filter(([studentId, value]) => {
        const trimmed = value.trim();
        if (trimmed === "") return savedForComponent.has(studentId);
        const parsed = Number(trimmed);
        if (Number.isNaN(parsed) || parsed < 0 || parsed > componentMax) return false;
        const existing = savedForComponent.get(studentId);
        if (!existing) return true;
        return Number(existing.score_obtained) !== parsed;
      }),
    [draft, savedForComponent, componentMax],
  );

  // Once nothing differs from the server there is no unsaved work to protect, so
  // the stored copy is dropped. Without this the draft outlived its usefulness
  // and, being applied on top of every later seed, kept reinstating stale numbers
  // over fresher ones.
  const isSynced = ready && unconfirmedByServer.length === 0;
  useEffect(() => {
    if (isSynced && key) clearScoreDraft(membershipId, key);
  }, [isSynced, key, membershipId]);

  function setScore(studentId: string, value: string) {
    setDraft((prev) => ({ ...prev, [studentId]: value }));
  }

  // A clear the server skipped (a newer score was entered after it) leaves ""
  // in this draft over a score that should stay. Put the server's value back,
  // once per finished clear, so the box shows the score that won and isn't
  // left as a pending clear one Save away from erasing it. Storage is patched
  // separately in the mutation's defaults, for when no screen is open.
  const finishedClears = useMutationState({
    filters: { mutationKey: SCORE_CLEAR_MUTATION_KEY, status: "success" },
    select: (mutation) => ({
      id: mutation.mutationId,
      payload: mutation.state.variables as BulkScoreClearPayload | undefined,
      skipped: (mutation.state.data as BulkScoreClearResponse | undefined)?.skipped ?? [],
    }),
  });
  // Clears that finished before this screen mounted are already handled: their
  // defaults patched storage, which is what this draft was seeded from.
  // Replaying them here could undo a box the teacher has emptied again since.
  const [handledClears, setHandledClears] = useState<ReadonlySet<number>>(
    () => new Set(finishedClears.map((c) => c.id)),
  );
  const unhandled = finishedClears.filter((c) => !handledClears.has(c.id));
  if (unhandled.length > 0) {
    // Render-time adjustment, guarded by the handled set so it runs once.
    const restore: Record<string, string | undefined> = {};
    unhandled.forEach(({ payload, skipped }) => {
      if (
        !payload ||
        payload.class_arm_id !== classArmId ||
        payload.subject_id !== subjectId ||
        payload.academic_period_id !== academicPeriodId
      ) {
        return;
      }
      skipped.forEach((s) => {
        if (s.grade_component_id !== gradeComponentId) return;
        if ((draft[s.student_id] ?? "").trim() !== "") return; // typed since
        const kept = savedForComponent.get(s.student_id);
        restore[s.student_id] = kept ? String(Number(kept.score_obtained)) : undefined;
      });
    });
    setHandledClears(new Set([...handledClears, ...unhandled.map((c) => c.id)]));
    if (Object.keys(restore).length > 0) {
      setDraft((prev) => {
        const next = { ...prev };
        Object.entries(restore).forEach(([studentId, value]) => {
          // Unknown yet (not in this cache): drop the key so the refetch the
          // clear triggered seeds it.
          if (value === undefined) delete next[studentId];
          else next[studentId] = value;
        });
        return next;
      });
    }
  }

  // Empties every box in the column. Written as "" per student rather than an
  // empty object so each emptied box is a deliberate clear that Save sends,
  // survives a refresh from storage, and isn't re-filled by the next refetch.
  function clearAll() {
    setDraft(Object.fromEntries((students ?? []).map((s) => [s.id, ""])));
  }

  // Every student's running total across all components of this subject, using
  // the draft for the column being edited so the figure moves as they type.
  const totals = useMemo(() => {
    const byStudent = new Map<string, number>();
    (scores ?? []).forEach((s) => {
      if (s.grade_component === gradeComponentId) return;
      byStudent.set(s.student.id, (byStudent.get(s.student.id) ?? 0) + Number(s.score_obtained));
    });
    Object.entries(draft).forEach(([studentId, value]) => {
      const parsed = Number(value);
      if (value.trim() === "" || Number.isNaN(parsed)) return;
      byStudent.set(studentId, (byStudent.get(studentId) ?? 0) + parsed);
    });
    return byStudent;
  }, [scores, gradeComponentId, draft]);

  return { draft, savedForComponent, queued, changed, cleared, setScore, clearAll, totals, draftKey: key };
}

// A typed value is only sendable if it's a number within the component's
// snapshotted maximum — the same bound the backend enforces, checked here so a
// slip is caught at the keystroke rather than as a 400 on the whole batch.
export function scoreError(value: string, max: number): string | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  if (Number.isNaN(parsed)) return "Numbers only";
  if (parsed < 0) return "Can't be negative";
  if (parsed > max) return `Max is ${max}`;
  return null;
}

export { clearScoreDraft };
