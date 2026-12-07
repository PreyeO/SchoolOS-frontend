import { describe, expect, it } from "vitest";

import type { ClassArmSubject } from "@/features/teaching-assignments/types";

import { lockableSubjects } from "./lockable-subjects";

function offering(name: string, is_active?: boolean): ClassArmSubject {
  return {
    id: `off-${name}`,
    subject: { id: name, name, level: "junior_secondary", is_core: false, ...(is_active === undefined ? {} : { is_active }) },
    class_arm_id: "arm-1",
    class_name: "JSS 1",
    arm_name: "A",
    created_at: "2026-10-11T00:00:00Z",
  } as ClassArmSubject;
}

describe("lockableSubjects", () => {
  // SPNPSS: Agricultural Science had scores, so it couldn't be removed from
  // the arm, only deactivated. The backend then locks without it; Publish
  // Results kept waiting on it.
  it("leaves out deactivated subjects, as the backend's lock does", () => {
    const subjects = lockableSubjects([offering("Mathematics", true), offering("Agricultural Science", false)]);
    expect(subjects.map((s) => s.name)).toEqual(["Mathematics"]);
  });

  it("treats a subject with no is_active flag as active", () => {
    expect(lockableSubjects([offering("English")]).map((s) => s.name)).toEqual(["English"]);
  });

  it("is empty before offerings load", () => {
    expect(lockableSubjects(undefined)).toEqual([]);
  });
});
