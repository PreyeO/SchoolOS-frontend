import type { SubjectResponse } from "@/features/onboarding/types";
import type { ClassArmSubject } from "@/features/teaching-assignments/types";
import { isActiveOffering } from "@/lib/school/active-subject";

// The subjects a class arm's result lock waits on: those it is offered AND
// that are still active. Mirrors the backend's
// ResultsService._expected_subjects_for_arm (results/services.py), which
// filters is_active=True on both the subject and the offering, so neither a
// subject deactivated school-wide nor one turned off on this arm blocks the
// lock or counts toward a student's average.
//
// Needed because GET /class-arms/{id}/subjects/ returns every offering,
// deactivated ones included. Without this filter Publish Results kept such a
// subject as "not submitted" and never showed the button while the backend
// would have locked (reported by SPNPSS, 2026-12-07).
//
// `is_active` missing counts as active, the backend's default.
export function lockableSubjects(offerings: ClassArmSubject[] | undefined): SubjectResponse[] {
  return (offerings ?? []).filter(isActiveOffering).map((o) => o.subject);
}
