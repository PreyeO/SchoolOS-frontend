// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { SCHOOL_ENDPOINTS, STUDENT_ENDPOINTS } from "@/lib/api/endpoints";
import { apiUrl, server } from "@/test/msw/server";
import { signInAs } from "@/test/fixtures";

import { getOverviewStats } from "./dashboard-api";

// Only the student figures are under test; the other tiles aren't fetched.
const ONLY_STUDENTS = { viewStudents: true, viewStaff: false, viewAttendance: false, viewAnalytics: false };

// A school where 1,000 student accounts are active but only 980 hold a seat:
// 975 active + 5 suspended. The other 20 have graduated or left, which changes
// enrollment_status and leaves the account (membership.is_active) on.
function serveSchool({ capacity = 1120 as number | null, detailFails = false } = {}) {
  server.use(
    http.get(apiUrl(STUDENT_ENDPOINTS.LIST()), ({ request }) => {
      const params = new URL(request.url).searchParams;
      const byStatus: Record<string, number> = { active: 975, suspended: 5, graduated: 20 };
      const status = params.get("enrollment_status");
      const count = status ? (byStatus[status] ?? 0) : 1000;
      return HttpResponse.json({ count, next: null, previous: null, results: [] });
    }),
    http.get(apiUrl(SCHOOL_ENDPOINTS.DETAIL("school-1")), () =>
      detailFails
        ? HttpResponse.json({ detail: "boom" }, { status: 500 })
        : HttpResponse.json({ id: "school-1", name: "FGC", ...(capacity === null ? {} : { student_capacity: capacity }) }),
    ),
  );
}

describe("getOverviewStats: Total Students", () => {
  beforeEach(() => signInAs("m1", ["admin"]));

  // The reported bug: the tile counted active accounts (1,000), more than the
  // 980 seats the subscription counts.
  it("counts seats in use (active + suspended), not every active account", async () => {
    serveSchool();
    const { students } = await getOverviewStats(ONLY_STUDENTS);
    expect(students.value).toBe("980");
    expect(students.trend.label).toBe("of 1,120 seats");
  });

  it("still shows the count when capacity is missing or can't be loaded", async () => {
    serveSchool({ capacity: null });
    expect((await getOverviewStats(ONLY_STUDENTS)).students).toMatchObject({ value: "980", trend: { label: "enrolled" } });

    serveSchool({ detailFails: true });
    expect((await getOverviewStats(ONLY_STUDENTS)).students).toMatchObject({ value: "980", trend: { label: "enrolled" } });
  });

  it("fetches nothing for an admin without view_students", async () => {
    const { students } = await getOverviewStats({ ...ONLY_STUDENTS, viewStudents: false });
    expect(students.permitted).toBe(false);
  });
});
