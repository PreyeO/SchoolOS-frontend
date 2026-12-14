import type { SubjectResponse } from "@/features/onboarding/types";

// A deactivated subject keeps existing so its scores and offerings still point
// at something, but every write path rejects it — offering it on an arm,
// assigning a teacher, entering scores all 400 with "Subject not found in this
// school." So it must never reach a picker that feeds one of those.
//
// Missing flag means active: a response predating the field describes a live
// subject, and defaulting the other way would empty every picker.
export function isActiveSubject(subject: Pick<SubjectResponse, "is_active">): boolean {
  return subject.is_active !== false;
}

// A subject on a class arm is live only when both flags hold: the offering
// itself (turned off on this one arm when removed after scores existed) and the
// subject (turned off school-wide). Mirrors the backend's
// ResultsService._expected_subjects_for_arm — anything failing this is out of
// the lock, averages, rankings and score entry. GET /class-arms/{id}/subjects/
// still returns both kinds so history can be shown; filter with this.
export function isActiveOffering(offering: {
  is_active?: boolean;
  subject: Pick<SubjectResponse, "is_active">;
}): boolean {
  return offering.is_active !== false && isActiveSubject(offering.subject);
}
