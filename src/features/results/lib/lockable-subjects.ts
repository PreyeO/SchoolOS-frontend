import type { SubjectResponse } from "@/features/onboarding/types";
import type { ClassArmSubject } from "@/features/teaching-assignments/types";

// The subjects a class arm's result lock waits on: those it is offered AND
// that are still active. Mirrors the backend's
// ResultsService._expected_subjects_for_arm (results/services.py), which
// filters is_active=True, so a deactivated subject never blocks the lock nor
// counts toward a student's average.
//
// Needed because GET /class-arms/{id}/subjects/ returns every offering,
// deactivated subjects included. A subject with scores can't be removed from
// an arm, only deactivated school-wide, and that is exactly the case where
// Publish Results kept it as "not submitted" and never showed the button
// while the backend would have locked (reported by SPNPSS, 2026-12-07).
//
// `is_active` missing counts as active, the backend's default.
export function lockableSubjects(offerings: ClassArmSubject[] | undefined): SubjectResponse[] {
  return (offerings ?? []).filter((o) => o.subject.is_active !== false).map((o) => o.subject);
}
