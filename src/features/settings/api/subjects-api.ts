import { apiClient } from "@/lib/api/client";
import { SUBJECT_ENDPOINTS } from "@/lib/api/endpoints";
import type { PaginatedResponse } from "@/lib/api/types";
import type { SubjectResponse } from "@/features/onboarding/types";
import type { BulkUpdateItem } from "../lib/subject-bulk-edit";

// page_size=100 (backend max) — NERDC subject lists across multiple levels can
// easily exceed the default 25/page, and there's no pagination UI here to page through.
// Every subject the school has, active and deactivated, all pages. Was one page
// of 100 (the backend's max_page_size), which a school teaching Primary, JSS and
// SSS can pass: subjects past it were silently missing from every screen using
// this list, including the deactivated-subject exclusions in the results counts.
export async function getSubjects(): Promise<SubjectResponse[]> {
  const subjects: SubjectResponse[] = [];
  let page = 1;
  for (;;) {
    const { data } = await apiClient.get<PaginatedResponse<SubjectResponse>>(SUBJECT_ENDPOINTS.LIST(), {
      params: { page_size: 100, page },
    });
    subjects.push(...data.results);
    if (!data.next || data.results.length === 0) break;
    page += 1;
  }
  return subjects;
}

// PUT, and the response is a bare array rather than the paginated envelope the
// list uses — it returns only the subjects that were submitted.
export async function bulkUpdateSubjects(subjects: BulkUpdateItem[]): Promise<SubjectResponse[]> {
  const { data } = await apiClient.put<SubjectResponse[]>(SUBJECT_ENDPOINTS.BULK_UPDATE(), { subjects });
  return data;
}
