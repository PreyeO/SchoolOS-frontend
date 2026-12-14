# SchoolOS — Project Guide (for Claude Code)

Read this and `API.md` before building. The backend code in this workspace (the `SchoolOS-backend` folder) is the **source of truth** for API contracts — reconcile anything here against it, and prefer reading the serializers/urls/views over assuming. The backend moves fast; re-check rather than trusting a stale ⚠️ here.

**`SchoolOS-backend/` is read-only.** Read it as much as needed to confirm contracts (or hit the running dev server directly to verify live) — never create, edit, or delete anything inside it. It's a separate codebase the user develops directly. A missing endpoint or field is a gap to report, not something to patch here.

## What this is
SchoolOS is a school-management SaaS for Nigerian K–12 schools (daycare/creche, nursery, primary, junior & senior secondary), sold to private schools. Users: school owners/admins, bursars, teachers, parents, students. Frontend is this repo (`SchoolOS-frontend`); backend is Django/DRF in `SchoolOS-backend`.

## Stack
- **Next.js (App Router)** + **TypeScript (strict)** + **Tailwind** + **shadcn/ui**
- **Zustand** = client/UI/auth state · **TanStack Query** = server state (never put server data in Zustand)
- **react-hook-form + zod** = forms/validation · **axios** = HTTP · **sonner** = toasts · **jwt-decode** = token claims · **lucide-react** = icons · **recharts** = charts
- **TipTap** = the announcement body editor, and the *only* rich-text surface in the app. Locked to the backend's bleach allowlist — see the Announcements block below before touching its config.
- **Vitest** + **Testing Library** + **MSW** = unit tests (`npm run test`). See "Testing" below.

## Testing
Set up 2026-10-15. `npm run test` runs once; `npm run test:watch` while working.
- **Stack:** Vitest 5 (`vitest.config.mts`), `@testing-library/react` + `user-event` + `jest-dom` for anything rendered, MSW 3 for the network. `@vitejs/plugin-react` is pinned to **v5**: v6 pulls in a Babel 8 RC that conflicts with shadcn's Babel 7. `@types/node` moved to `^22` for Vitest 5, which matches the Node 22 runtime.
- **Colocate:** `foo.ts` → `foo.test.ts` beside it. Test files follow the 150-line rule too; split by behaviour.
- **Node is the default environment** (pure logic, fast). A test that renders, or touches `window`/`localStorage`, starts with `// @vitest-environment jsdom`. Forgetting it fails loudly (`document is not defined`).
- **Network:** never mock our own `lib/api` client. Mock the server with `server.use(http.patch(apiUrl(TEACHER_ENDPOINTS.DETAIL(id)), ...))` from `src/test/msw/server.ts`. Endpoint constants already start with `/api/` and carry the exact trailing slash, so build handler URLs from them, never by hand. That way the real client, interceptors and `getErrorMessage` all run. An unmocked request **fails the test** (`onUnhandledFrame: "error"`; MSW 3 renamed it, and v2's `onUnhandledRequest` is silently ignored).
- **Prefer pure functions:** when logic sits inside a hook, extract it to a `lib/` function and test that (e.g. `resolveMobileTabs`, pulled out of `useMobileTabs`), rather than mocking hooks.
- **What to assert:** behaviour the user or the server sees: rendered text by role or label, request payloads captured in an MSW handler, returned values. No snapshots.
- **A bug fix gets a test that fails without the fix.** Check a new test by breaking the code once and watching it go red.
- **Fixtures:** `src/test/fixtures.ts` has minimal `student`/`roster`/`score`/`record` rows (only the fields the logic reads, cast on purpose) and `signInAs(membershipId)` for hooks that scope device storage by membership. Hooks that read the mutation cache need a `QueryClientProvider` wrapper. A queued-but-unsent save is simulated with `client.getMutationCache().build(...)` and a never-resolving `mutationFn` (see `use-score-draft.test.tsx`).
- **Coverage so far.** **Batch 1 (pure logic):** nav access and matching (`data/navigation`, `isNavActive`), mobile tab resolution, `getErrorMessage` and its classifiers, `toTeacherPayload` / `teacherTypeBlocker`, `buildPlatformReach`, `estimateProration`, `isSyntheticEmail`. **Batch 2 (offline drafts):** `createDraftBook`, `useScoreDraftSync`, `useScoreDraft`, `useRegisterDraftSync`. These cover:
  - seeding from the server, with stored edits on top after a reload;
  - roster filtering;
  - no wipe while data is still loading;
  - columns and days kept apart;
  - on fresher data, a colleague's entry shows while local typing is kept;
  - a queued save counts as committed, but its stored copy is not deleted until the server has it (the offline-refresh bug);
  - rejected register marks revert only after the refetch lands.

  Each was checked by reintroducing the bug and watching the test fail.

  **Batch 3 (components, RTL + MSW):**
  - `RouteAccessGuard`, with a real-shaped `/me` served by MSW: a teacher is kept off admin URLs; an admin is kept off a screen their role lacks the permission for; an admin working as a teacher is offered "Switch to Admin", but only when that profile could open the page.
  - `EditTeacherDialog`: self mode shows only name and phone; only changed keys are PATCHed; nothing is sent when nothing changed; a blank name is stopped client-side; an admin sees the teacher-type warning but Save stays enabled; the server's 400 text is toasted, and the dialog stays open.

  - `OffboardDialog` + `useOffboardTeacher`: the copy says whether they lose all access or keep another role; offboarding needs a non-blank reason, which is sent trimmed; the deleted profile is **not** refetched (the 404-flash fix); a refusal keeps the dialog and the typed reason.
  - **Gated links** (`src/lib/auth/gated-links.test.tsx`): one table of every teacher-reachable hint that links to an admin screen. A teacher gets the sentence without the link, an admin with the role gets the link, and a restricted admin doesn't. **When you add a `useCanAccess`-gated link, add a row to `CASES`.**

  - **Bulk import** (`BulkImportPanel`): preview POSTs without committing and shows ready and skipped rows; confirm re-sends the same file to the commit route; the result shows the passwords-once warning and the download; a refused commit is toasted and stays on preview. `buildBulkImportCredentialsCsv` (pulled out of the download) covers quoting, the missing-password note, and formula escaping (`=`/`+`/`-`/`@` → tab prefix). The commit's **timeout** branch ("may still have completed") is not tested: it needs axios's real timeout in jsdom.
  - `useOffboardParent`: no refetch of the current-parent lookup it just made 404 (see the bug fix below).

  **Next candidates:** the score-entry page once it's split, the commit-timeout branch above, and `useOffboardAdmin`, which matches the tested teacher pattern but has no test of its own.
- **Component-test helpers:**
  - `renderWithClient(ui)` (`src/test/render.tsx`) gives a fresh QueryClient (no retries) and a `user` from user-event.
  - `meResponse(membershipId, personas, permissions)` builds a `/me` body.
  - Mock `next/navigation` per file with `vi.hoisted` + `vi.mock` (see `route-access-guard.test.tsx`).
  - Mock `sonner` to assert toasts. That's a third-party UI side effect, not our code.
  - `setup.ts` resets the auth and persona Zustand stores after each jsdom test.
- **jsdom runs on the API's origin** (`environmentOptions.jsdom.url`). jsdom's XHR enforces CORS, so on its default localhost origin every mocked response failed as "Network Error". The trap: `/me` then never loads, permissions stay `null` ("unknown = allow"), and **access tests pass for the wrong reason**. If an "allowed" test is new, pair it with a "denied" one.
- **Run time:** about 15s warm, up to a minute cold. Most of it is jsdom startup per file. `isolate: false` would save a few seconds but lets Zustand store state leak between files, so it stays off.

## Folder structure
```
src/app/                (marketing)/ (auth)/ (dashboard)/  + api/ layout globals
src/components/         ui/ (shadcn) · shared/ · layout/ · landing/sections/ · providers/
src/features/<domain>/  schemas/ types.ts api/ hooks/ components/   (co-located per domain)
src/hooks/  src/lib/{api,auth,tenant,validations,utils}  src/stores/  src/types/  src/data/  src/config/
```

## Hard conventions (apply to EVERY prompt)
- **No file exceeds 150 lines.** Split along real seams (subcomponents, hooks) — never line-count theater. When a domain's `types.ts` or the endpoint registry outgrows it, split into a folder behind a barrel (`results/types/*` → `results/types.ts`, `lib/api/endpoints/*` → `lib/api/endpoints.ts`) so call sites don't change. **Four known exceptions — see "Deliberate 150-line exceptions" below.**
- **DRY + separation:** schema / types / api call / TanStack hook / UI are separate files. No inline `fetch` in components.
- **Reach for the shared primitive before hand-rolling.** `components/ui/` has `Input`, `Select`, `Button`, `Dialog`, `Sheet`; `components/shared/` has `ErrorState`, `OfflineNotice`, `ArmPicker`, `PersonSearchSelect`, `PaginationControls`, `ConfirmDeleteDialog`; `features/staff/components/teacher-picker.tsx` is the load-once/filter-locally/hold-a-selection teacher chooser (distinct from `PersonSearchSelect`, which is server-search and fires on click). Form controls must go through `Input`/`Select` — both set `text-base md:text-sm`, because iOS Safari zooms the whole page when a focused control is under 16px.
- **Never link someone to a screen they can't open** (tested: add each new gated link to `CASES` in `src/lib/auth/gated-links.test.tsx`). Any `<Link>` inside empty-state, error or hint copy on a screen a *teacher* can reach must be gated on `useCanAccess(href)` (`lib/auth/use-can-access.ts`), which asks the nav registry the same question `RouteAccessGuard` does. When it's false, rewrite the sentence — don't just drop the link ("An administrator adds the subjects a class takes" beats a dangling half-instruction). Eight of these leaked before the rule existed, including three in the persistent shell (sidebar footer Settings, user-menu Settings, topbar term chip), where every teacher saw them on every screen. Use `useCanAccess`, not `useIsSchoolAdmin` — routes change audience (the broadsheet went admin-only → staff mid-build) and a hardcoded persona check silently stops matching.
- **No hardcoded URLs/strings** in components — endpoints live in `lib/api/endpoints.ts`, colours/spacing come from design tokens, copy/config in `data/`/`config/`.
- **Prefer a class-arm detail action over the equivalent flat filtered list.** Several pairs return the identical serializer but the flat list demands `manage_academic_structure` while the detail action requires nothing — so the list 403s for teachers. Confirmed for `class-arms/{id}/subjects/` and `class-arms/{id}/subject-assignments/`; assume it for any new pair and verify with a teacher token.
- **Server components by default;** add `'use client'` only where interactivity lives.
- **Import via the `@/` alias.** File naming: components `PascalCase.tsx`, hooks `use-thing.ts` → `useThing`, others `kebab-case.ts`.
- **Preserve trailing slashes exactly** as the backend defines them (some endpoints have them, some don't).
- **Every grid gets a base column count** (`grid grid-cols-1 sm:grid-cols-2`, never bare `grid sm:grid-cols-2`). Without one, the phone layout uses an implicit `auto` track, which can't shrink below its widest unbreakable content. A long notice title or email then pushes the card about twice the phone's width, and the `truncate` inside does nothing. `grid-cols-1` is `minmax(0,1fr)`, so it can. Values that may be one long token (synthetic student emails, `student.<adm>.<slug>@internal…`) also need `break-all` or `wrap-break-word`, plus `min-w-0` on their flex/grid parent.

## Deliberate 150-line exceptions (counts re-checked 2026-09-01)

Four files are knowingly over the limit. This is a decision, not an oversight — don't "fix" them casually.

| File | Lines |
|---|---|
| `features/results/components/score-entry-page.tsx` | 441 |
| `features/attendance/components/attendance-page.tsx` | 508 (re-counted 2026-10-18) |
| `features/results/components/publish-results-page.tsx` | 418 |
| `features/results/components/behaviour-page.tsx` | 343 |

**Why:** all four carry offline state — draft seeding *during render*, paused-mutation queues, and reconciliation against a query's `dataUpdatedAt`. The order of those render-time state updates is load-bearing (see the comments in `use-register-draft-sync.ts` and `use-score-draft-sync.ts`). **The draft hooks are now tested (2026-10-15, see Testing), but the screens themselves aren't**, and `tsc`/`eslint`/`build` cannot detect a broken seed ordering, a dropped border, or marks that silently stop restoring after a reconnect — a bulk-refactor pass through these files in Aug 2026 shipped exactly such a styling regression, caught only by chance. Splitting them is a real risk with no safety net, and they are already densely commented on *why* each ordering is what it is, which is the part that's hard to reconstruct.

**When to revisit:** split them under cover of a feature change to that screen, when you're clicking through it to test anyway. If you want them compliant sooner, the prerequisite was tests around the draft hooks (seed on new column, re-seed on fresher server data, queued-counts-as-committed). **Those exist as of 2026-10-15**, so a split that keeps the hooks' interfaces intact is now a routine refactor. Still click through offline save, refresh and reconnect afterwards, because the tests cover the hooks, not the page wiring.

**Also:** never bulk-rewrite JSX with a script. Two regex passes in that same sweep went wrong (one silently no-op'd on multi-line attributes, the other stripped Tailwind classes from elements it wasn't targeting). Hand-edit, or verify every hunk.

**A fifth exception, of a different kind: `data/countries.ts` (264 lines).** A flat ISO 3166-1 lookup table (249 entries), generated 2026-08-24 by pulling `django_countries.countries` directly off the running backend — not hand-typed — so it can't drift from what `StudentProfileUpdateSerializer` accepts for `nationality`. This is data, not logic, same class as `nigerian-states.ts`; it's only long because there are 249 countries rather than 37 states. Splitting a flat lookup table alphabetically would be line-count theater with no readability gain — there's no real seam to split along. If it needs regenerating, re-run the same `django_countries.countries` pull against the live backend rather than hand-editing entries.

## Error & toast handling (uniform)
- The backend returns `{ "detail": ... }` where `detail` is a **string OR an array of strings**, for both success and error.
- Route EVERY error through the shared normalizer in `lib/api/get-error-message.ts` — never read `error.response.data.detail` directly in a component/hook. Toast via sonner.
- Some success responses return objects (school, stage, created records) instead of `detail` — handle those explicitly (e.g. student-create returns credentials; onboarding steps return the created records).
- **403s get a distinct message, not the generic error copy.** `HasSchoolPermission`/`HasPlatformPermission` both return the same generic `{"detail": "You do not have permission to perform this action."}` regardless of endpoint, so there's nothing useful to show from the message itself — `isPermissionDeniedError()` (`lib/api/get-error-message.ts`) keys off the 403 status instead. Every list/detail/settings page's `isError` branch renders the shared `<ErrorState error={error} resourceLabel="..." />` (`components/shared/error-state.tsx`), which shows "You don't have permission to view X" for 403s and the generic "couldn't load, please refresh" otherwise.

## Auth & tenancy
- Base URL from `NEXT_PUBLIC_API_BASE_URL` (dev: `http://localhost:8000`). School domain from `NEXT_PUBLIC_SCHOOL_DOMAIN`.
- Tokens (`access`,`refresh`) stored in **localStorage** via zustand `persist` (dev; move to httpOnly cookies before launch — noted as TODO). Deliberately localStorage, not sessionStorage — the latter is scoped per tab, which broke opening a dashboard link in a new tab (it saw an empty store and bounced to `/login` despite the user being authenticated elsewhere).
- Axios request interceptor attaches `Authorization: Bearer <access>` — **except on public routes** (`PUBLIC_RULES` in `lib/api/client.ts`): signup, verify-email, resend-verification, login, password-reset request/confirm, refresh, and `POST /api/demo-requests/`. A stale token on a public route causes a 401 — that bug has bitten before. **Rules are `{ path, methods? }`, not bare paths**: `/api/demo-requests/` is public for POST (the marketing form) and authenticated for GET/PATCH (the platform lead queue), and matching on path alone sent the admin's reads out with no header. The same predicate gates the refresh interceptor, so getting it wrong breaks recovery too.
- Decode the access token (`jwt-decode`) for claims: `user_id`, `school_id`, `membership_id`, `personas` (e.g. `["admin","owner"]`), `is_platform_admin`.
- **Multi-tenant:** each school lives on a subdomain (`<slug>.myschoolos.io` — matches the backend's computed `School.subdomain`). Subdomains don't resolve on `localhost` — use a dev fallback (`lvh.me`). Never hardcode the domain — read `env.SCHOOL_DOMAIN`, which made the `schoolos.com` → `myschoolos.io` rename a config change rather than a hunt.
- **Signing in on the apex hands the session to the subdomain** (`lib/auth/handoff.ts` → `/auth-handoff`). The token is portable — the backend validates a signature, not an origin — but `localStorage` is per-origin, so it has to be carried across explicitly. It travels in the URL **fragment**, which never reaches a server; the landing page strips it from history, rotates the refresh token (the backend rotates and blacklists, so the copy that travelled is dead within a second), warms the school store, then hard-navigates. An earlier postMessage/iframe version worked in Chrome and silently did nothing in Safari, which partitions storage for cross-origin iframes. Anyone entering via their own subdomain never touches this: `getCurrentSchoolSlug()` scopes their login from the hostname and they stay put.
- The apex-vs-tenant decision lives in `src/proxy.ts` — **`proxy.ts`, not `middleware.ts`**: Next 16 renamed the convention, and it runs on the nodejs runtime (edge unsupported). It matches `/` only.
- Source `school_id` from the decoded token (fallback `currentSchool.id` in the school-store).
- **`currentSchool` (school-store) reflects other users' edits via refetch-on-mount/focus, not push.** It's written at login/verify-otp/create-school time, and directly by whichever mutation made an edit — a different already-logged-in session (or a second tab) wouldn't otherwise see the change until logout/login. `useSyncSchoolData` (mounted in `DashboardShell`) re-runs `useSchoolProfile`/`useAcademicSessions` (TanStack default: refetch on mount + window refocus) and syncs the result back in via `hydrateSchool`/`updateSession`. This is deliberately not real-time/live — no WebSocket or SSE layer exists in `SchoolOS-backend`, and adding one is out of scope for this workspace (backend is read-only here). A tab left open, focused, and never refreshed still won't pick up another user's change until it refocuses or something else remounts it.

## Domain rules
- **Levels:** `creche`, `nursery`, `primary`, `junior_secondary`, `senior_secondary`. A school picks 1+ at create-school (`levels` array).
- **school_type** (`nursery`|`primary`|`secondary`|`combined`) is **derived** from levels by bands (early=creche+nursery, primary, secondary=jss+sss): one band → that band's value; multiple bands → `combined`. Both are sent; the array carries the truth.
- **Class/subject templates** are filtered by the school's `levels`. Nursery has a subject template; creche has none (add-your-own). Class arms are **optional** (omit `arms` when a class has none — do not send `arms: []`).
- **Grading** is school-configured, one `GradingSystem` per level, via `/settings/grading` — NOT backend-auto-defaulted (there's no seed/template endpoint for it, unlike classes/subjects). `data/grading-defaults.ts` only supplies frontend-side prefill suggestions (a common CA/exam split; WAEC's 9-point A1–F9 scale for senior secondary, a simpler A–F scale elsewhere) — fully editable, not enforced. Components (weights) must sum to 100; ranges must be contiguous and cover 0–100 with no gaps/overlaps — enforced both client-side (`features/settings/schemas/grading-schema.ts`) and server-side (`academic/services.py`).
- **Onboarding resume is forward-only:** the backend stage (`current_step`) is the source of truth; steps before it are read-only (create-only endpoints → re-POST would duplicate). `OnboardingWizard` always seeds itself from the server's `current_step` on load — it has no query-param/deep-link way to jump to an arbitrary step, so anything that sends a user "back into onboarding" should link to bare `/onboarding` and let it resume itself.
- **Every onboarding step is skippable**, not just Branding/Subjects — `advance_onboarding` accepts `skipped: true` for any step in `_ONBOARDING_STEP_ORDER` (records it in `skipped_steps`, still resumable, never sets `is_completed` except on `review`). All four data-entry steps' hooks expose `{ save, isSaving, skip, isSkipping }`.
- **Gating: onboarding is owner-only, enforced on both ends.** Frontend: `canDoOnboarding()` checks `personas.includes("owner")`. Backend: `IsSchoolOwner` (`accounts/permissions.py`) guards the `onboarding`/`advance_onboarding`/`review` actions on `SchoolViewSet`, and `UserService.advance_onboarding` re-checks `membership.is_owner` as defense-in-depth. A non-owner admin gets routed straight to `/dashboard` (`resolve-post-auth-path.ts`) rather than bouncing through `/onboarding`. The dashboard home's setup checklist (`SetupChecklist`) uses the same `canDoOnboarding()` check and renders nothing for non-owners.
- **Dashboard setup checklist vs. backend onboarding state are two different "complete" concepts.** The checklist's own completion (`useSetupStatus`) is derived from real data (branding customized, ≥1 session/class/subject) — a school can be `onboarding_progress.is_completed: true` (wizard finished, possibly via skips) while the checklist still shows real gaps, and that's intentional. Checklist item links route to `/onboarding` while the wizard itself isn't finished (`stage.is_completed === false`), and to their respective Settings pages once it is — routing an unfinished-wizard click straight to a Settings page would let the owner complete the same data without ever advancing `onboarding_progress.current_step`, desyncing the wizard's resume position. The "fully set up" banner's dismissal persists in localStorage, keyed per school (`schoolos-checklist-dismissed:{schoolId}`).

## Design system
- **Palette (CSS vars):** deep pine base (`#0E2A24` ink, `#1E5B4F` primary), amber accent (`#F2A93B`), grass (`#3FA66A`), clean off-white (`#F6F7F3`). The dashboard shell must apply each **school's** `primary_color`/`accent_color` as CSS vars, falling back to these.
- **Fonts:** Bricolage Grotesque (display), Hanken Grotesk (body — legible on cheap Androids), JetBrains/Geist Mono (system labels).
- **Quality floor everywhere:** premium/standard look (Linear/Vercel/Stripe-level), brand-coloured (no rainbow charts), skeleton loaders, designed empty/error states, responsive to ~360px, full a11y (labels, keyboard, focus mgmt, `aria-live`, focus-trap dialogs, contrast, reduced-motion). Sidebar nav is collapsible accordion groups driven by `data/navigation.ts`.

## Phase status
**Built:** scaffold → landing → signup → verify-otp/resend → create-school → login (+multi-school selection, branding correctly hydrates via `GET /api/schools/:id/`) → onboarding UI wired to real APIs (branding, academic session, classes, subjects, review with edit/add/delete — Phase 4.2) → owner-only onboarding gating (frontend + backend) → premium dashboard shell + full navigation IA → dynamic school-color system (sidebar, buttons, charts, icon badges, focus rings, and — via a portal-container fix — modals/dropdowns/mobile nav too, all driven by each school's `primary_color`/`accent_color`) → Dashboard Settings (School Profile, Sessions & Terms, Classes & Arms, Subjects, Roles & Permissions — all five with well-designed, non-onboarding-reused UI: tables/tabs/search where the data warrants it) → invitations (create flows: admin/teacher/parent/student, + roles list for admin-invite `role_id`; part 2: pending-invites list/filter/resend + public accept-invite page) → Staff/Student/Parent directories (read-only list + detail, search/filter/pagination, admin-driven student password reissue) → parent↔student linking (link/unlink from either detail page, via a shared searchable person picker) → forgot/reset password (/forgot-password → /reset-password, mirrors the signup → verify-otp two-page pattern) → School Admins directory (list/detail + role assign/unassign, pairs with Roles & Permissions) → cross-cutting bug-fix pass: cross-tab session persistence (localStorage), Staff→Teachers rename, invite `invalidated` status, shared permission-denied (403) UI, Skip buttons on every onboarding step, and dashboard checklist owner-gating/wizard-resume-routing/dismiss-persistence → refetch-on-mount/focus school-data sync (`useSyncSchoolData`) so branding/term changes made by other sessions show up without a fresh login → Settings > Grading (`GradingSystemViewSet`: one grading system per level, components + grade ranges, full CRUD) → dashboard home's Recent Activity wired to real `GET /api/audit-logs/` data (was 100% mock, capped at 5 entries) → `date_joined_school` shown on Admin/Parent detail pages (already had it on Teacher's) → school switcher wired to real memberships (`GET /api/schools/`, filtered to the caller's own by `SchoolViewSet.get_queryset`) and `POST /api/auth/switch-school/`, replacing the two-school mock. → Audit Log screen (`/settings/audit-log`): day-grouped timeline, free-text action filter over the real 40 action strings, From/To date pickers, actor search, and the first surfacing of `changes` before/after diffs. → duplicate-school warning on create-school (`GET /api/schools/search/`) → one-click "Make current" term action (`POST /api/academic-periods/:id/mark-current/`).

**Since then (daily-ops, all against real endpoints):** Attendance (register + bulk-mark, with a full offline layer — service worker shell precache, TanStack persistence, paused-mutation queue) → Teaching Assignments (arm subject offerings + subject-teacher assignment, bulk-assign in one request) → Results pipeline: Score Entry (per-component score sheet, offline-capable), Result Review (approve/reject), Publish Results (broadsheet lock/unlock), Behaviour Ratings + Principal's Remarks → Report cards (JSON detail, HTML preview in an iframe, single PDF, bulk class-arm PDF/ZIP with skipped-student reporting) + per-level Report Card settings → **Broadsheet** (`/results/broadsheet`: whole arm × all subjects, reconciled against roster and offerings so students with no scores and subjects with no scores are both visible; print-scoped) → **Leaderboard** (`/results/leaderboard`: overall by average, or per-subject within an arm or across a class; dense-ranked so ties share a place).

**Codebase sweep (2026-08-18):** shared `Select` primitive introduced and 20 hand-rolled `<select>`s migrated onto it (fixes the iOS sub-16px zoom on every picker); shared `TeacherPicker` replacing two near-identical hand-rolled teacher choosers; `TermBadge` + `NoCurrentTermNotice` replacing six copies each across the results screens; hardcoded error copy replaced with `<ErrorState>` so 403s stay distinct; `client.ts` public-route allowlist now reads from `ENDPOINTS` instead of duplicating four literal paths; `results/types.ts` and `lib/api/endpoints.ts` split into folders behind barrels. Files over 150 lines went 26 → 4.

**Since the sweep (through 2026-08-24):**
- **Offline cache was corrupting itself.** `shouldPersistQuery` didn't check `query.state.status`, so *pending* queries were dehydrated with a live `promise` that `JSON.stringify` wrote as `{}`; the next `hydrate()` threw and `persistQueryClientRestore` deleted the whole cache, which also meant `resumePausedMutations` never ran and queued marks were never replayed. One offline session poisoned every later one. Fixed, plus `persistKeyFor` now reads the membership from localStorage (`readPersistedMembershipId`) — it was reading a zustand store that reports pre-hydration state inside a `useState` initializer, so the key was permanently `:anonymous` and the per-membership scoping never happened.
- **Service worker no longer registers in development** and tears down anything already installed. `cacheFirst` deliberately never revalidates `/_next/static`, which is right for content-hashed production assets and fatal in dev where Turbopack rewrites chunk URLs on every edit — it served dead chunks while the dev server stayed perfectly healthy and its log stayed clean.
- **Offline gates use `isPaused && !data`,** never `isPending && isPaused` — a *disabled* query is pending with `fetchStatus: "idle"`, so the conjunction silently never fires. That bug left My Classes blank.
- **Promotion** (`/promotion`): source arm → source/target session, per-student destination prefilled from the backend's suggestion, bulk "send everyone to", partial batches, repeaters (assign a same-level arm). Rows lock on `already_in_target_session`.
- **Dashboards:** admin home's three charts were returning hardcoded figures (enrolment 402→486, fees at 82%) rendered identically to the real KPI tiles — now empty with per-chart copy saying *why*. Both homes gained a results block (admin: publish readiness + review backlog; teacher: their own submission status) since attendance had three of four blocks.
- **Report-card remarks reframed.** `CLASS_TEACHER_REMARK` is a top-level `ReportCardSection`, independently togglable from the behaviour ratings — so a remark nested under trait scales read as a conduct note. Both remark screens now show a one-line result context (`StudentResultContext`) and use the card's own section wording.
- **Permission-aware links** — see the convention above.

**Fees (2026-08-24) — the module is complete, in three screens:**
- **Fee Structure** (`/settings/fees`, Settings › Fee Structure): per class × term, create/edit/remove. Built there rather than at `/fees` because that nav item's own description was already *"Configure fee items, amounts, and class-based fee plans"*, and it's configuration — set once a term, not touched daily. `DELETE` deletes *or* deactivates depending on whether payments/waivers reference the item, and returns 204 either way, so the toast stays neutral and retired lines reappear behind a "Show retired fees" toggle.
- **Fees & Invoices** (`/fees`, Finance): the bursar's desk. Search a student → term → live ledger, record payment (capped at the remaining balance), waive/un-waive, per-student payment history with receipt PDFs.
- **Payments** (`/payments`, Finance): two tabs — *Who owes* (class-arm defaulters) and *Payment log* (school-wide, paginated, receipt download). "Automated payment reminders" from the nav description do **not** exist; there's no backend for them.
- **Dashboard wired:** `collection-summary` now feeds the fee chart and the `feeCollectionPct` KPI (previously an honest `—`). The chart's Y axis carried `unit="%"` from its hardcoded-percentage days and would have labelled millions of Naira as `12400000%`; it now formats compact Naira.

**Audit log was silently dropping the acted-upon student's name (fixed 2026-08-24).** `cleanTargetRepr` (`format-audit-entry.ts`) blindly cut every `target_repr` at its last `": "`, on the assumption every repr followed the `str(target)` convention (`"<Type> @ School: id"`) the truncation was built for. `enrollment.updated`'s repr doesn't — it's an explicit, already-finished string (`"Name (ADM): oldClass oldArm → newClass newArm (session)"`) that carries its own legitimate colon with no `@ School` beside it — so the blind cut took the student's name off with it, leaving only the class move. Traced every one of the 82 actions in `audit/enums.py` against its actual call site (explicit `target_repr`/`target_repr_fn` vs default `str(target)`) to confirm this was the *only* one affected — see the comment in `format-audit-entry.ts` for the full reasoning. The fix: only run the colon-cut when the `@ SchoolName` strip actually matched something, since an explicit repr never contains that substring. Verified against real repr strings pulled from the backend source — every `"@School: id"` case is byte-identical to before, `enrollment.updated` now keeps the name.

**Payments → Fees deep link (2026-08-24).** Clicking a student's name in the arrears table (`/payments` → Who owes) now routes to `/fees?student=&period=` and lands directly on that student's ledger for the *same* term they were shown owing against — not the current term, since jumping to "current" could show a different balance than the one that prompted the click. `student-fees-page.tsx` reads those params via `useStudentFeesSelection` (`features/fees/hooks/`), which also keeps the URL a live bookmark of whatever's selected afterwards (mirrors `attendance-page.tsx`'s own arm/date sync) — refreshing or sharing the link returns to the same student, not a blank search box. The id→record resolution runs through `useStudentDetail`, which now takes an optional `enabled` so it can sit idle until a deep link actually needs it.

**Term pickers on the reading screens (2026-08-24).** Review, Broadsheet, Leaderboard and Publish were all hard-locked to the current term. All four now carry a `TermPicker`, defaulting to the current term but free to move; Review also gained class and subject filters. Every one of those endpoints already accepted a period — this was purely a frontend limit.

- **Reading vs writing is the line.** Score entry, behaviour and remarks stay locked to the current term, because a score belongs to the term it was earned in and back-dating one is a correction that belongs to the unlock workflow. *Reviewing, publishing and ranking* a past term are all routine — a school that fell behind still has to lock last term before report cards go out. `use-score-sheets`'s comment about there being no picker still applies, but only to entry.
- **`useTermSelection` (`lib/school/use-term-selection.ts`) is the one source of that state** — seven screens were deriving it inline from the same three helpers. The three fees pages were retrofitted onto it at the same time, so the fallback chain (chosen → current → newest session's first term) can't drift.
- **`TermBadge` turns amber when you're not on the current term.** Publishing is the reason: locking the wrong term is not a mistake to make quietly.
- **`NoTermsNotice` is new and distinct from `NoCurrentTermNotice`.** With a picker, a school whose terms exist but none is marked current is no longer blocked — it falls back to the newest. Only *no terms at all* blocks these screens now. The locked screens keep the original notice.
- **The review queue's truncation warning was comparing against the displayed count.** With a class or subject filter applied that's always fewer, so it would have claimed "this term exceeds the 100-per-request limit" on every filtered view. It now compares against what was fetched.

**Backend catch-up (2026-08-24)** — five capabilities that existed server-side with no consumer:
- **Update Student** (`PATCH /api/students/:id/`) — 18 whitelisted fields, surfaced as **one Edit per card** on the student detail page (Admission / Personal & medical / About) rather than one giant form, because PATCH is partial and nobody should open eighteen fields to fix one allergy. `admission_number` is excluded server-side and absent here — confirmed live that sending it is silently ignored. Blank inputs are converted to `null` (see `toPayload`), because the API and the detail page render `""` and `null` differently. **Gated on `edit_students` OR any teacher** — `useCanEditStudent` mirrors the backend's `CanEditStudentProfile`; the teacher branch is deliberate (a teacher may need to record a medical note for a child they don't teach) and dropping it would hide an action teachers are entitled to.
- **Class arm detail** (`GET /api/class-arms/:id/`) — class context, class teacher, offered subjects and the current roster in one call. New screen at `/classes/[armId]`, reachable by clicking an arm in Settings › Classes. `ClassRowReview` gained a `linkArms` prop, **off by default**, because that component is shared with the onboarding Review step where a link out would drop someone mid-wizard.
- **Student admission-date filter** (`?date_of_admission_after/before`) — added to the directory filter bar. This is when they joined the *school*, not their enrolment into a class for a session; either bound works alone.
- **Audit action catalog** — was 69 entries against the backend's 82, so 13 actions (all of fees and announcements, plus `student_profile.updated`, `enrollment.updated`, `report_card_settings.updated`) fell through to the generic fallback. Now 82/82 with **no drift in either direction**; new files under `lib/actions/` for fees and announcements, plus three new categories. Re-run that diff whenever the backend adds actions — there is still no catalog endpoint.
- **Attendance list date-range filter** (`?date_after/before`) — exists, documented in the endpoint comment, and deliberately **not** wired: `daily-summary` answers the same question by aggregating server-side, and no screen needs the raw per-record span. The list has no `student` filter, so it can't back a per-student attendance history either.

**Announcements (2026-08-24) — one screen, `/announcements`, serving two jobs**, because the API serves two lists from one route. A member holding `post_notices` gets every notice in the school plus compose/edit/delete; everyone else gets a read-only inbox the *server* has already filtered to notices aimed at a persona they hold. Nothing is hidden client-side, and an admin who also teaches still reads their own notices here rather than on a separate screen. Notices aimed at audiences a manager isn't in are marked *"not shown to you"* so they don't read as something missed.

- **TipTap was added to the stack for this** (`@tiptap/react`, `@tiptap/pm`, `@tiptap/core`, `@tiptap/starter-kit` — v3 bundles link and underline, so no extra packages). It is configured in `features/communication/lib/editor-extensions.ts` so it **cannot emit a tag the backend won't keep**: `code`, `codeBlock` and `horizontalRule` are disabled and headings capped at h1–h4. This is not caution — bleach uses `strip=True`, so an unsupported tag loses its markup while its *text survives as bare unwrapped text*. Verified live: a code block came back as naked text, `<hr>` vanished. Widening the editor without widening `announcements/services.py`'s allowlist silently corrupts what people write.
- **`.prose-announcement` in `globals.css` styles both the editor and the rendered notice** from one rule, so the two can't drift. It exists because Tailwind Preflight resets h1–h4, ul, ol and blockquote to nothing — without it an author's structure vanishes visually on publish while remaining in the HTML.
- **The board is day-grouped** ("Today" / "Yesterday" / "Thu, 20 Aug"), reusing the audit log's grouping — which was generalised out to `lib/text/group-by-day.ts` for the purpose, since both screens read as a chronology. It groups consecutive same-day runs in a single pass, so it must only ever be handed a list already ordered by `created_at`, or a day will open twice.
- **Cards are avatar-led**, using `created_by.photo` via the shared `PersonAvatar`. A notice should read as something a person posted, not a row in a table.
- **`category` landed 2026-08-24 and is wired** (`general | celebration | urgent | event`, plus a `?category=` filter). The ask that produced it is kept at [`docs/asks/announcement-category.md`](asks/announcement-category.md) as a template for future ones. Treatment lives in `features/communication/lib/categories.ts`: **`general` renders exactly as it did before categories existed** — no icon, no badge, no colour — and `urgent` is the only one that restyles the card rather than just adding a badge. Keeping the default plain is what keeps the other three meaningful. The compose picker is radios, not a select, so an author posting about a flood can *see* that Urgent exists.
- **Both board filters run client-side**, including category, even though the backend now supports `?category=`. The whole list already arrives in one `page_size=100` request for the audience filter — which has no server equivalent — so filtering the same array twice is one request instead of two and both toggles stay instant. Switch category to the server filter if this ever needs real pagination.
- **Watch for `font-body`** — it doesn't exist. The body token is `--font-sans`, so the utility is `font-sans`. An unknown Tailwind class emits no CSS at all, and `tsc`/`eslint`/`build` all pass while the element silently inherits the wrong face; the category badge inside the `font-display` heading hit exactly this.
- **`getErrorMessage` was fixed while verifying this.** DRF *serializer* validation answers `{"audience_personas": [...]}`, not `{"detail": ...}` — and only the latter was handled, so every such 400 across the whole API showed "Something went wrong" instead of the real message. The fix is purely additive (it only runs where `detail` was absent).

**Three fees gotchas worth remembering** (all confirmed live, all documented in `API.md`):
1. **The ledger has a different gate from everything else.** `GET /api/students/{id}/fees/` sets `required_permission = None` and lets `FeesService._assert_ledger_visible` decide — admin with `view_fees`, **any teacher**, self, or linked parent. Payments and waivers need `view_fees`. A teacher gets 200 on the ledger and 403 on both lists, so those sections are permission-gated in the UI rather than left to fail.
2. **`collection-summary` is gated on `view_analytics`, not `view_fees`** — the only fees route that differs. It shares a query with the enrolment and attendance charts, so its 403 is caught and returned as `[]`; anything else still throws.
3. **An empty defaulters array means "everyone is settled", not "no data".** The endpoint omits any student whose balance is zero.

**A dating correction, made 2026-08-27:** every entry above stamped "2026-08-24" was written on 2026-08-27 — the date got copy-pasted forward from the doc's own prior content instead of read fresh each time. The work itself and its ordering are accurate; only the calendar date on each entry is wrong. Not corrected retroactively (would be a large, purely cosmetic diff); flagged here so nobody dates a decision off it. Everything from this point on uses the real date.

**UI fixes and small wiring, 2026-08-27** — a batch of user-reported issues, each verified against backend source before changing anything:
- **Audit log is now filterable by action, not just free text.** `action-options.ts` derives a grouped dropdown (by category, mirroring the timeline's own icon groups) straight from `ACTION_CATALOG` — so it can't drift from the 82 actions the catalog already knows about the way the icons briefly did. The old free-text `?action=` box asked someone to type `grade_range.created` from memory; gone.
- **Two wording fixes were the same bug in two places.** Both the class-teacher assignment dialog and the admin attendance notice implied attendance-marking needs a class teacher assigned. Checked `attendance/views.py`'s own docstring: *"marking is restricted to any teacher at the school (not just the arm's class_teacher)."* Both were wrong. The assignment dialog's warning now names the real consequence instead — `results/services.py`'s `set_class_teacher_remark` is identity-gated on `class_arm.class_teacher_id`, so with nobody assigned, nobody can write that report-card section. The attendance notice just states the true reason (admins have no override, by design) with no false call-to-action.
- **Teacher dashboard's Classes tile** now says "class arms you teach and/or lead" instead of the vaguer "assigned to". `useMyClasses` already carries `isFormClass` per class, so splitting this into two separate counts (led vs. taught) is a filter away, not a re-fetch, if that's ever wanted instead.
- **Publish Results links to the matching Broadsheet.** Broadsheet gained `?arm=&period=` deep-linking (same pattern as the fees deep link), and Publish Results now has a "View broadsheet" button pointing at the exact arm+term on screen.
- **Student detail page shows results**, defaulting to the current term via the same `useTermSelection` used everywhere else, filterable to any other. Gated on the backend's own privilege check (`view_results` or any teacher) rather than letting a 403 arrive and guessing what it means — a student's own page is reachable by an admin holding `view_students` but not `view_results`, and for that caller a 403 there is a real permission gap, not "not published yet". **Open interpretation call:** "default to the last result" is read as *the current term*, not *the most recently published term ever* — finding the latter automatically would mean probing every term newest-to-oldest until one returns a locked summary, an N-request cost with no backend support. Flagged to the user, not yet resolved either way.
- **Promotion now shows its real validation errors.** `usePromotionPreview`'s 400s (e.g. *"Source and target session must be different."*) were being swallowed by the shared `ErrorState`'s generic "couldn't load" fallback, with a Try Again button that could never fix a rejected input. Added `isValidationError` (a 400 check) to `get-error-message.ts` so `PromotionList` shows the actual message for a genuine validation refusal, while 403s and unreachable-server cases still get `ErrorState`'s own (correct) handling.
- **Sidebar navigation feedback ("still a bit difficult to navigate") was left alone** — no concrete spec was given, and reorganizing nav IA on a guess risks doing real damage to muscle memory across every screen. Needs a follow-up conversation about what specifically is hard to find, before touching `data/navigation.ts`.

**Bulk student import (2026-08-27).** Invitations → Student tab now has a "One at a time" / "Bulk import (CSV)" toggle; the second mode is a 3-step flow (`features/invitations/components/bulk-import-panel.tsx`) mirroring promotion's own preview→commit shape: choose a CSV → preview (applied/skipped tables, nothing written yet — `commit=False` server-side) → confirm (re-POSTs the same `File` object to the real `bulk-import` route) → a result screen with a per-row credentials table plus a "Download credentials" CSV export, for handing out passwords at a scale printing one slip at a time doesn't fit. A "Template" button downloads a starter CSV with the exact header `BULK_STUDENT_IMPORT_COLUMNS` requires, since the backend rejects the whole file on any header mismatch.
- **The two POSTs needed an explicit `Content-Type: "multipart/form-data"` override.** `client.ts`'s instance default is `application/json` for every request; traced through axios's own `transformRequest` source, a `FormData` body under a JSON content-type gets `JSON.stringify`'d instead of sent as a file — this is axios's real behavior, not a hypothetical. Overriding the header per-call avoids that branch; axios then clears it again downstream (`resolveConfig.js`, `isFormData(data)` branch) and lets the browser set the real header with its multipart boundary, same as an unconfigured FormData post would. This was the app's first true file upload, so nothing to copy from elsewhere in the codebase — confirmed by reading node_modules' axios source directly rather than assuming.
- **The credentials CSV export escapes spreadsheet-formula injection** (`bulk-import-credentials-csv.ts`) — a name or admission number starting with `=`, `+`, `-` or `@` gets a leading tab before quoting, since Excel/Sheets would otherwise treat that cell as a formula when the export is reopened. The static template file doesn't need this (its rows are hardcoded), only the export built from the uploaded CSV's own data.
- **Not verified live.** Docker was unresponsive for this entire piece of work — every contract above (the two routes, the response shape, the three account-resolution cases, the fixed column set) came from reading `accounts/views.py`/`serializers.py`/`services.py` directly, not from a round-trip. `tsc`, `eslint`, and a full `next build` (all 76 routes) are clean, and the dev server serves `/invitations` with the new toggle — but no file has actually been POSTed to the backend. First thing to do once Docker's back: upload a real CSV through the UI and confirm the preview and commit responses match what's documented above, especially the multipart header behavior described.

**Parent self-service (2026-08-27).** Parents had a home screen listing their children and a hardcoded "what's coming" list; nothing behind it was real. Now: **Announcements opened to parents *and* students** (one nav change — `AnnouncementsPage` already had a complete read-only branch for non-managers, and `announcements/services.py` already filters by `audience_personas__overlap`, so the whole feature was gated shut by a `staffItem()` that contradicted its own description), and a new **`/my-children` → `/my-children/[studentId]`** pair where a parent reads each child's report card and fee ledger for any term.
- **Everything is reused, not rebuilt.** `useReportCard` + `ReportCardBody`, `useStudentLedger` + `LedgerPanel`, `useTermSelection`/`TermPicker`/`TermBadge`/`NoTermsNotice` — all built for the admin/bursar screens, all generic over a `studentId`, all wired here unchanged. The only shared-component edit: `LedgerPanel.payments` became optional, since it's read solely inside the `canViewFees` branch and a parent has no such query to hand over.
- **The parent's own permission model is "none", and that's the point.** `ChildResultsTab` deliberately does *not* copy `student-results-section.tsx`'s `useIsTeacher() || useHasSchoolPermission("view_results")` gate — that's the *privileged*-caller check, and a parent holds no school permission at all, so gating that way would hide the screen from the only person it exists for. It queries directly and lets `ResultsService.get_report_card` decide (linked-parent allowed, but only once the arm's broadsheet is locked). A 403 there is the ordinary pre-publish state, so the copy says the result isn't published yet rather than `ErrorState`'s "you don't have permission", which would read as a broken account. Fees are the opposite case — balances are live with no lock step — so a plain `ErrorState` is correct there.
- **The detail header reads from `/me`, never `GET /api/students/:id/`** — that endpoint is gated on `CanViewStudents` (admin-with-`view_students` or any teacher), so a parent 403s on it *for their own child*. `useParentChild` matches the route param against `me.parent.student_links` instead, which also means an id that isn't theirs shows "we couldn't find that child" instead of a permission error. Not a security boundary — both endpoints re-check `ParentStudentLink` live on every request — just a better failure.
- **Nav gating verified by exercising the real registry**, not by eye: `canAccessPath`/`getNavGroupsForPersonas` confirm My Children is parent-only (the flat item's prefix match covers `/my-children/<id>` too, same as `/students` covers `/students/<id>`), Announcements now reaches all four personas, and the admin (48 items) and teacher (12) sidebars are byte-identical to before.
- **Student self-service was deliberately NOT built** — see the backend gap below. A student cannot learn their own `StudentProfile.id`, so every self-service endpoint is unreachable for them; a screen would have shown a permanent error. `StudentHome` is untouched apart from gaining Announcements.
- **Not verified live.** Docker stayed unreachable for this work too. Clean `next build` (78 routes, both new ones generated), clean `eslint`, dev server serves every affected route 200, and the nav gating was checked programmatically — but no parent-persona round-trip against the real backend has happened. Worth one click-through as a real parent once Docker's back, mainly for the pre-publish 403 copy and the live link check.

**Parent/student screens redesigned, same day.** The first version rendered only `/me` data, which is a name and an admission number — so the cards read as empty placeholders however they were styled. The fix was a data problem, not a CSS one: **the ledger and report-card responses a parent may already read nest a full `StudentListItem`**, which carries the child's photo and current class, alongside the balance, term average and position. Fetching those per child is what filled the screens.
- **`useChildrenOverview`** fetches ledger + report card per child via `useQueries` (two requests per child, bounded by how many children one parent has), **reusing the exact query keys** `useStudentLedger`/`useReportCard` already use — so opening a child from a card renders from cache rather than refetching what the home screen just loaded. Same pattern as `useTeacherOverview`, including its `isPending && !isPaused` per-item gate so one uncached child can't hang the grid offline.
- **A 403 on the report card is a first-class state, not an error.** It means the arm isn't published yet, so the card says "Not published", the detail tab gets a designed waiting state ("Nothing is missing on your side"), and the snapshot tile shows `—` with a caption. Every tile distinguishes *absent* from *zero* — a `₦0` where "not billed this term" belongs, or a `0%` where "not published" belongs, would each read as a fact and both would be wrong.
- **Only money owed gets colour.** A settled balance is green, an outstanding one is plain ink, and nothing else on the card competes — if every figure is highlighted, the one that needs acting on stops standing out.
- **`RecentNotices` lives in `features/communication/`, not `features/parent/`** — it's an announcements component, and the student home uses it too. Safe on any persona's home because the backend scopes the list by `audience_personas` overlap before it arrives, so it cannot surface a notice its reader shouldn't see whatever screen embeds it.
- **`ordinal()` is new in `lib/text/`** (`3rd in class`, with the 11–13 carve-out). The leaderboard renders ranks too and should use it rather than growing a second copy.
- **Student home gained the notices digest and guardian emails/avatars**, but still no results or fees — that's the missing-`StudentProfile.id` backend gap below, now recorded as a comment in `student-home.tsx` so the absence doesn't read as an oversight to the next person in the file.

**Parent portal restructured around a child switcher, same day (2026-08-27).** The card-per-child layout above was replaced within hours: cards don't scale (a parent with five children gets five cards and no way to focus), and `My Children` under an `Overview` nav group was poor IA. The model is now the one the app already uses for schools — **pick a child once, every screen is scoped to them**.
- **`useSelectedChild` + `parent-store`** hold the choice. Only the id is persisted, never the child record: names, classes and links come from `/me` every load, so a renamed, moved or unlinked child can't be served from a stale copy. The stored id is **resolved against `/me` rather than trusted**, falling back to the first child — `ParentStudentLink` has no soft-delete, so unlinking hard-deletes the row and both services re-check it live; a stale id would otherwise 403 every query on every screen with nothing on screen explaining why.
- **`ChildSwitcher` renders as plain text with one child**, not a disabled dropdown. A control that opens to reveal the only option already shown promises a choice that isn't there — and one child is the common case.
- **Four screens** (`/child/results`, `/child/fees`, `/child/attendance`, `/child/profile`) plus the dashboard, all sharing `ChildContextBar` and `childScreenGuard` — the latter a plain function, not a hook, so it can run after an early return without breaking the rules of hooks.
- **Real analytics, from endpoints that already existed.** `useChildPerformance` asks for the report card once per term in the session (reusing `REPORT_CARD_QUERY_KEY`, so the results screen and dashboard never fetch a term twice) and plots average-per-term. Unpublished terms 403 and are **dropped, not plotted as zero** — a term nobody released is not a term the child scored nothing in — and the card states how many are missing so a short line doesn't read as a dip. Below two points it renders a figure instead of a chart: one dot is not a trend, and early in a session exactly one term is published. `SubjectScoresChart` sorts high-to-low (alphabetical carries no meaning) and accents only sub-40 bars — one "needs attention" colour, not a per-grade rainbow. `FeeProgress` is a stacked bar, not a donut: three parts summing to a known total, with **waived kept separate from paid** because "the school wrote this off" and "you paid this" are different facts.
- **Attendance is a nav item badged "Soon" pointing at `ComingSoon`** — deliberately *unavailable*, not merely unbuilt. `attendance/views.py`'s `get_queryset` returns `qs.none()` to any non-staff caller, so a parent gets a silent empty `200` rather than a `403`, and `attendance/filters.py` has no `student` field. There is no data a screen could show. Both the nav entry and the route file carry that reasoning so nobody "finishes" the screen against an endpoint that will always be empty.
- **Deleted with the restructure:** `/my-children` (both routes — now correctly 404s), `my-children-page`, `child-detail-page`, `child-card`(+skeleton), `child-results-tab`, `child-fees-tab`, `use-parent-child`, `use-children-overview`. The switcher means only the selected child is fetched, so the N-children `useQueries` fan-out went with them.
- **Verified:** clean `next build`, clean `eslint`, no type errors, every file under 150 lines, clean dev log, and the nav gating re-checked programmatically — `/child/*` is parent-only, `/my-children` 404s, and the admin (48 items) and teacher (12) sidebars are unchanged. **Still no live backend round-trip** (Docker unreachable all session), so no real chart has drawn real data.

**Parent parity pass (2026-08-27, same day).** A systematic audit of every admin per-student capability against what a parent may reach, plus the fixes it produced. The full list — including what's blocked and why — is written up for the backend developer at [`docs/asks/parent-portal-gaps.md`](asks/parent-portal-gaps.md).
- **Report card PDF download added for parents.** `students/{id}/report-card/pdf/` sets `required_permission = None` and routes through `ReportCardRenderService.render_pdf` → `build_context` → `ResultsService.get_report_card`, so it applies the *same* linked-parent-and-published check as the JSON call — a parent 200s on it. It renders in the school's own `ReportCardSettings` template for that level, so a parent downloads exactly the document the admin designed under Settings › Report Card Templates. Reuses `useDownloadReportCard` unchanged (it already took a bare `studentId`).
- **The subject bar chart was replaced, not moved as-is.** It went from Results to the dashboard on request, and the form changed on the way: the dataviz guidance is explicit that past ~7 meaning-carrying classes the right answer is a table, not more colour — and a senior arm offers a dozen subjects. It's now `SubjectPerformance`, a sorted meter list: one hue for magnitude (identity was never the job), full subject names with no axis fighting for room, exact scores as text, and no legend needed. The one status colour is a genuine status — a sub-40 score is a fail on every scale in `data/grading-defaults.ts` — and it ships with the words "Below pass" beside it, never colour alone. Recharts is gone from this block entirely; the trend line still uses it, correctly, for change-over-time.
- **The ledger's last column stopped lying to read-only viewers.** `LedgerTable` headed it "Actions" and `LedgerRow` rendered an empty cell for an unpaid row when the viewer held neither `record_fees` nor `edit_fees` — a blank that reads as missing data. It now heads "Status" and shows the row's state for such viewers. This is not parent-only: an admin with `view_fees` but neither write permission had the same dead column.
**Email masking narrowed to teachers and parents (2026-09-01).** School admins are shown in full. They're the customer — the people SchoolOS holds a contractual relationship with and legitimately corresponds with about billing, access and support — so masking their address protected nobody and cost the panel something real. Teachers and parents stay masked: they're a school's own staff and families, and recognising a record is a different need from being able to contact them.

**Marketing anchors were dead on /book-demo (2026-09-01).** The navbar's Product/Features/Pricing/About linked to bare fragments (`#features`), and those section IDs live on the landing page. The navbar now renders on every marketing page, so from `/book-demo` each link pointed at an element that wasn't there and clicking did nothing. Now root-relative (`/#features`): they navigate home and then scroll, and behave exactly as before on the landing page itself. The footer had the same bug for the same reason — it renders there too — so its three real links were fixed with them. Verified in the built output: every anchor on `/book-demo` is root-relative and every target exists on `/`.

**Pilot form opened step 3 already showing errors (2026-09-01).** Arriving at "How to reach you", email and phone were red before the visitor had seen them.
- **The first diagnosis was wrong.** I assumed a zod resolver must validate the whole object on every pass, so step 2's `trigger` would mark step 3's fields, and "fixed" it by clearing them on arrival. It didn't hold: the bug persisted, and RHF's source says `trigger(names)` writes errors for **only** those names (`executeSchemaAndUpdateState` loops `for (const name of names)`). A clue was there all along — if `trigger` hadn't scoped, its return value would have been false and nobody could have advanced past step 2 at all.
- **The real cause: pressing Enter.** A bare `<form>` submits on Enter from any text input, and `handleSubmit` runs `_runSchema()` with no names then assigns `_formState.errors = errors` — the whole schema at once. So typing your name on step 1 and hitting Enter marked every later field invalid, and step 3 opened red without the button ever being pressed.
- Fixed where the behaviour is wrong rather than where it showed: **Enter now means "next" until the last step**, where it submits as expected. Textareas keep Enter as a newline. The `clearErrors` workaround was removed along with its false explanation — a wrong reason in a comment is worse than none.

**Demo requests screen was missing four of its six filters (2026-09-01).** `DemoRequestFilter` exposes `status`, `role`, `student_range`, `state`, `created_at_after` and `created_at_before`; the screen only used status and search. Added the other four as a filter bar, with status kept as chips above it — it's the one people reach for constantly, and burying it in a row of selects would slow the common case.
- A date **range**, not a single date: "leads from last week" is the question, and `created_at_after` alone can't ask it.
- Empty values are omitted rather than sent — django-filter treats an empty param as a real filter on some field types, so `""` is not the same as "no filter".
- The query key now carries the whole filter object; keying on two of six meant different filter sets shared a cache entry.
- **Verified live** against two seeded leads: every filter discriminates (role, student range, state each split 1/1), both date directions behave, and a combination that should match nothing returns 0. Test leads deleted afterwards.

**Platform sidebar collapsed its own group on every click (2026-09-01).** `useSidebarAccordion` re-derives the open group from `findNavItemForPath`, which only searched `NAV_GROUPS` — and `PLATFORM_NAV_GROUPS` is deliberately excluded from that registry because it must not be persona-filtered. So every `/platform/*` route matched nothing, the accordion found no active group, and closed the one that was open. The same gap meant **no platform row ever highlighted**, which nobody had reported but was the other half of the same bug.
- **Split matching from access**, rather than folding the platform groups into `NAV_GROUPS` wholesale. `findNavItemForPath` now searches both — it answers "which row owns this route", used for highlighting and the topbar title. `canAccessPath` keeps a `NAV_GROUPS`-only view, so a platform route can now be *identified* without becoming *reachable*; `/platform/*` stays gated by `PlatformGuard` rather than by the filler personas on `PLATFORM_NAV_GROUPS`.
- **Verified:** all seven platform routes resolve to their row and to the right group (Demo requests/All schools/Revenue → Schools, SchoolOS staff → People, Audit log → Activity); school routes are unchanged including `/students/<id>` → Students; and a teacher still can't reach `/students`.

**Teacher and parent emails masked in the platform directory (2026-09-01).** Adults keep their names — they're the people a platform admin corresponds with, so identifying the record is the point — but the address shows as `ma***@gmail.com`. Recognising a record and being able to contact or correlate someone are different needs, and only the first belongs on a vendor screen.
- The domain is kept on purpose: it tells support whether someone is on the school's own domain or a personal address, and identifies nobody by itself.
- A fixed three asterisks rather than one per hidden character, so the mask doesn't leak how long the address is. Verified across 11 cases including one-character locals, a missing domain, and a 40-character local that still renders `aa***@x.com`.

**Public-path check is now method-aware (2026-09-01).** The demo-requests panel failed with *"Authentication credentials were not provided."* — self-inflicted. `/api/demo-requests/` had been added to `PUBLIC_PATHS` so the marketing form wouldn't attach a signed-in admin's token, but that list matched on **path only**, and the same path serves the platform admin's `GET` and `PATCH`. Every read went out with no `Authorization` header.
- **It broke twice over.** `isPublicPath` is also handed to the refresh interceptor, so on the resulting 401 it declined to retry — believing the path was public. A stale token would have failed to recover for the same reason.
- Entries are now `{ path, methods? }`: absent means the whole path is public, present means only those verbs are. `/api/demo-requests/` is `["post"]`. The predicate takes the request config rather than a bare URL, since axios already carries the method.
- **Verified which requests carry a token**, because this is precisely the kind of rule that fails silently and in the safe-looking direction: POST demo-requests goes without one; GET, filtered GET and PATCH-detail all carry one; login/signup/refresh are unchanged; ordinary traffic is unaffected; and a config with no method defaults to `get` rather than accidentally matching as a public POST.

**Students de-identified in the platform panel (2026-09-01).** A SchoolOS employee could page through every school and see each child's **full name, email, phone, photo, gender, admission number and current class** — no school involvement required. Name + gender + class + photo together identify a specific minor, and supporting a school doesn't need any of it.
- Student rows now show **admission number and class only**. Teachers, parents and school admins are unchanged: they're adults, and they're the people a platform admin actually corresponds with, so identifying them is the point of the lookup.
- The search placeholder changes to "Search by admission number…" on that tab — checked first that `search_fields` includes `admission_number` and that searching one returns the student, so the promise is real rather than cosmetic.
- The screen says why, in one line, rather than leaving the difference to look like a bug.
- **This is display-only and does not solve the problem.** `GET /api/students/` still sends the whole record, so it's in the browser and the network tab regardless. The fix is a reduced serializer for platform-admin reads — `StudentProfileViewSet` already branches on platform vs school context for permissions, so the seam exists. Written up in `docs/asks/platform-student-exposure.md`, including the question of whether the panel needs student rows at all (billing needs a count, which `/schools/financials/` already gives; support needs an admission number, which the reduced shape covers).

**Demo requests wired into the platform panel (2026-09-01).** The backend shipped the `demo_requests` app, so the pilot form's TODO endpoint is now a real contract and the leads have somewhere to be worked.
- **The form needed no change.** Every enum value the backend chose matches what the form was already sending — roles, `student_range`, `best_time_to_call` — and `message` is accepted despite the serializer's comment claiming the frontend doesn't send it. Verified by POSTing the form's exact payload: 201, all fields stored.
- **One path, three permissions.** `POST` is `AllowAny` (the public form, still in `PUBLIC_PATHS` so a signed-in admin doesn't attach a token to it); `GET` needs `view_platform_demo_requests`; `PATCH` needs `manage_platform_demo_requests` and accepts **only** `{status}`. Confirmed live that lead-submitted fields are immutable — sending `school_name` alongside `status` left the name untouched — and that `DELETE` 405s.
- **Built as a work queue, not a table dump.** It defaults to **Pending** rather than All, because the useful first question is "who haven't we called yet". Phone and email are `tel:`/`mailto:` links, since the whole point of the screen is following a lead up. Status is an inline select rather than a dialog: it's the only mutable field, it's reversible, and a confirmation step per row would make the common action the slow one.
- Each row expands for levels, best time to call, and the free-text message — shown in full rather than truncated, since it's usually the most useful thing on the lead.
- The status mutation invalidates **every** filter combination, not just the visible one: moving a lead to "contacted" changes which status-filtered list it belongs to, so refreshing only the current view would leave the others stale behind the chips.
- **Verified:** all six filters (`status`, `role`, `student_range`, `state`, `search`, `created_at_after`) return correctly, the list is paginated with the documented row shape, and the status PATCH round-trips including a 400 on an invalid choice. Test lead deleted afterwards; the table is back to empty.

**The "no current session" bug was a store race, not the hand-off (2026-09-01).** `updateSession` merges into an existing school and **silently no-ops when `currentSchool` is null**. On a fresh origin the store starts empty and `useSyncSchoolData`'s two queries race: whenever the sessions query resolved before the school profile, the term was dropped and the effect never re-ran, because its only dependency was `sessions`. A manual refresh "fixed" it because by then the store was populated and the order stopped mattering.
- **Fixed by making the order irrelevant** — the sessions effect now waits for the school and re-runs when it arrives. Reproduced both orderings in a simulation of the real merge semantics: before, sessions-first yielded `null` permanently; after, both orderings yield the term.
- **The other four writers with the same silent-drop shape** (`updateBranding`, `setLevels`, `setClasses`, `updateSubjectCount`) are all onboarding-only, where the school is hydrated first, so they can't hit it today. Worth remembering they share the hazard.
- **The hand-off now warms the school store** before navigating, alongside the rotation. Both requests run together on a page already showing "Signing you in…". Without it the dashboard painted in the default SchoolOS palette and repainted once the profile landed — and an empty store is precisely what let the race above drop the term.
- **Audit of what else is origin-scoped** and therefore does not survive the move: `schoolos-auth` (handed over), `schoolos-school` (now warmed), `schoolos-query-cache` (refetches — correct, just no warm start), `schoolos-parent` (a parent re-picks their child once), and `schoolos-register-draft` / `schoolos-score-draft` — **a teacher's queued registers and score batches are per-origin**, so anyone who had been working on `www` before this change will not see those drafts on the subdomain. Nothing is lost server-side; they were never submitted.

**Hand-off switched from iframe to URL fragment (2026-09-01).** The postMessage bridge worked in Chrome and did nothing in Safari: Safari partitions storage for a cross-origin iframe, so the bridge wrote to a partitioned bucket the top-level subdomain couldn't read. The whole iframe implementation is removed — bridge route, sender, contract — rather than left behind a flag.
- **Tokens now travel in the URL fragment**, which is never sent to a server (not in the request line, not in `Referer`), so it reaches no log. What it does touch is browser history, and that is handled in order: the landing page strips the fragment with `replaceState` *first*, then stores the pair, then **immediately rotates**. The backend added `ROTATE_REFRESH_TOKENS` + `BLACKLIST_AFTER_ROTATION`; verified live that refresh now returns a new pair and the old token 401s with *"Token is blacklisted"*, so the copy that travelled in the URL is dead within a second. That change needed a **container restart** to take effect — settings are read once at startup.
- **`next` is validated against open redirect.** It arrives from a URL and is echoed into a redirect with a fresh session attached. Verified blocked: `//evil.com`, `/\evil.com` (read as protocol-relative by some browsers), `https://`, `http://`, `javascript:` and bare `evil.com`.
- **Rotation is guarded against StrictMode's double effect** — rotating twice would blacklist the token just stored and log the user straight out.
- **The landing page hard-navigates rather than client-routes**, which is what fixes the reported *"no current session"* bug. The app boots on the hand-off page with an empty auth store; a client route carries that boot forward, and anything that keyed off "no session" at startup — the persisted query cache keys off `membership_id` — stays wrong until a manual refresh. A full load guarantees every store and query starts authenticated.
- **`TermChip` also fixed at the source.** The store holds `null` both for "no term is current" and "we haven't looked yet", so the chip announced *"No current term"* on every fresh boot and corrected itself a moment later. It now shares `useAcademicSessions`' query key (same cache entry, no extra fetch) and stays silent until the answer arrives. A chip that flashes a warning and then retracts it teaches people to distrust it.

**Hand-off raced hydration; fixed with a ready signal (2026-09-01).** The first version sent the tokens on `iframe.onload`, which fires when the child *document* loads — before React hydrates and attaches the bridge's message listener. So the tokens were posted into a void, no ack came back, and it timed out into the apex fallback every time. The bridge was deployed and returning 200 the whole while, which is what made it look like the approach itself had failed.
- **The child now speaks first.** It attaches its listener, *then* announces `HANDOFF_READY`; the apex sends only on that signal. The apex registers its own listener before appending the iframe, so the announcement cannot be missed in the other direction.
- Trusted origins are now enumerated rather than only expressed as a predicate, so the ready announcement is addressed to each apex origin by name instead of `"*"`. It carries nothing secret, but a wildcard target in auth code is the kind of thing that gets copied somewhere it does matter.
- **Verified by simulating both windows** (10 cases): ready → tokens → ack resolves true; tokens are pinned to the school origin and sent *only* after ready; a silent bridge sends no tokens at all and times out to the apex; and a message from a foreign origin triggers neither the send nor the ack.
- **Rotation is not currently possible**, which matters for the fragment fallback: verified live that `POST /api/auth/refresh/` returns `['access']` only — `ROTATE_REFRESH_TOKENS` is unset, so the same refresh token stays valid for its full 7 days. A bridge cannot "immediately rotate" what the backend never reissues. If the fragment approach is ever needed, it needs `ROTATE_REFRESH_TOKENS: True` **and** `BLACKLIST_AFTER_ROTATION: True` (plus the `token_blacklist` app) first, or the exposed token simply survives.

**Cross-subdomain session hand-off (2026-09-01).** Signing in at `www` now lands on `<slug>.myschoolos.io/dashboard`, restoring the school-specific URL that the removed redirect used to attempt — but moving the session across instead of assuming it travels.
- **The token was never the problem.** It's a JWT validated by signature; the backend has no idea which origin holds it, and one minted via `www` works identically from `fgc.` (demonstrable from Postman). What doesn't cross is `localStorage`, which is per-origin. So the tokens are handed over explicitly.
- **Not via the URL, and the token lifetimes are why.** `ACCESS_TOKEN_LIFETIME` is 60 minutes but `REFRESH_TOKEN_LIFETIME` is **7 days**, and both have to travel or the session dies at the first refresh. A query string reaches Vercel/Cloudflare logs and the `Referer`; a fragment avoids both but still lands in browser history, readable by any script on the destination page before it's stripped. A seven-day credential in the history of a shared staffroom machine is not worth a nicer URL.
- **postMessage into a hidden iframe** on the school's origin instead: tokens never touch the URL, never enter history, never reach a server. `targetOrigin` pins the recipient; the bridge checks `event.origin` coming in.
- **The origin allowlist is the security boundary.** Only the apex may hand a session to a subdomain — deliberately *not* other tenant subdomains, which would otherwise let one school plant tokens on another's origin. Verified: `fgc.myschoolos.io` and `graceland-collage.myschoolos.io` are both rejected, as are `myschoolos.io.evil.com`, `wwwXmyschoolos.io` and plain-`http` variants.
- **Fails closed, never blocks access.** No ack within 2.5s — bridge undeployed, storage partitioned, network gone — and the user simply stays on the apex with a working session. The nicer URL is the only thing ever lost.
- `/auth-bridge` is a top-level route so it inherits no shell and no `AuthGuard` (a guard would bounce it to `/login` before it could receive the session it exists to receive), is `noindex`, and renders nothing. Confirmed in the build output; `proxy.ts` only matches `/`, so it passes through untouched.
- **Unverified:** Safari storage partitioning. `www.` and `<slug>.` are the same site, so the iframe should get normal first-party storage rather than a partitioned bucket, but that can't be tested from here. If it does get partitioned the hand-off simply fails closed and the user stays on the apex.
- Context: the tenant worker fix shipped, so `fgc.myschoolos.io/` now 307s to `/login` with `x-schoolos-routing: tenant host=fgc.myschoolos.io`. Anyone entering via their own subdomain was already staying there; this closes the last gap, which was the marketing site's Log in link.

**Post-login subdomain hand-off removed (2026-08-31).** *(Superseded 2026-09-01 — the hand-off is back, carrying the session across rather than assuming it travels. The constraint below is why, and still holds.)* Reported as "after logging in at www I don't see my school's subdomain". Investigating it found the reverse of a cosmetic problem: the URL staying on the apex is the path that *works*, and the one case that did redirect was silently logging people out.
- **Tokens live in `localStorage`, which is scoped per origin.** `www.myschoolos.io` and `fggc.myschoolos.io` are different origins, so `window.location.href = "https://<slug>.myschoolos.io/dashboard"` delivered the user to their subdomain with an empty token store, and straight back to `/login`.
- **It only fired when the caller already knew the slug**, which on the apex meant the multi-school picker alone — so it hit exactly the users with more than one school. Two such accounts exist (`p@gmail.com`, `ayibakep@gmail.com`, both `fgc` + `graceland-collage`). A single-school user never had a slug to redirect with, which is why the reported symptom was a wrong URL rather than a failed login.
- **A third instance: switching school from a subdomain.** `use-switch-school` passed the *new* school's slug and then hard-navigated — so switching from `fgc.` to `graceland-collage.` crossed origins too. It wasn't in the first grep because it never referenced `external`; `tsc` caught it when the argument was removed.
- **The apex is now the canonical app host.** Subdomains still work for anyone who goes to one directly — `getCurrentSchoolSlug()` reads the host and scopes their login automatically, and they stay put. What's gone is the forced hop. `external` was removed from the resolver contract entirely rather than left always-false, along with `lib/tenant/school-url.ts`, so nobody rewires a redirect without first solving the session.
- **Reinstating it needs the session shared across subdomains** — a cookie scoped to `.myschoolos.io`, ideally httpOnly and set by the backend. That's the real fix if the subdomain URL matters commercially; until then, crossing origins mid-flow logs people out.
- **Verified** by executing the real `resolveNextStep` against the apex hostname before and after: the multi-school case went from an absolute cross-origin URL to `/dashboard`, and no path can now return an absolute URL. **Not verified in a browser** — there is no browser automation in this project, so the session loss itself is inferred from per-origin storage rather than observed.

**Pilot contact step simplified (2026-08-31).** The "how should we reach you?" chooser is gone, along with WhatsApp as a named channel. Email and phone are both required, and a free-text box was added.
- **Both details rather than one.** The chooser asked for only the matching field, which was tidier but left a single route to the school; taking both is also a simpler question to answer than one that changes the form beneath you. The zod `superRefine` that made the requirement conditional went with it — validation is back to plain per-field rules.
- **The free-text field is the only place someone can say something the form didn't think to ask** ("we run three campuses", "we're mid-term, can you wait"). Last, clearly optional, capped at 1000 characters.
- `best_time_to_call` stayed — it's a time, not a channel, and wasn't part of the removal.
- **Verified:** 13 schema cases, including both details missing (both flagged), the prefilled `+234` still treated as empty, and the message boundary at exactly 1000 and 1001 characters. Confirmed no `whatsapp` / `contact_method` reference survives anywhere in the feature or the built page.

**Pilot form reworked into three steps (2026-08-31).** One long column became *About you* (2 fields) → *Your school* (5) → *How to reach you*, with a step counter and progress bar so it doesn't read as open-ended. `Next` validates only the fields on screen via react-hook-form's `trigger`, and is `type="button"` — a submit there would run the whole schema and surface errors for steps the visitor hasn't reached yet.
- **Contact channel is chosen, not assumed.** WhatsApp / Email / Phone call, and only the matching field is then asked for — picking Email shouldn't require a phone number. The mapping lives once in `CONTACT_METHODS` (`field`, `inputLabel`, `hint`), read by both the schema and the form. Enforced with a zod `superRefine` that attaches the error to the field the visitor can actually see. The success state names the channel they picked, since promising WhatsApp to someone who asked for email is a small broken promise and the last thing they read.
- **A real bug the tests caught: `08012345678` was rejected.** The inherited E.164 pattern required a leading 1-9, so the way a Nigerian actually writes their own number failed validation — exactly the "argue with a prospect" failure the loose validation was meant to avoid. `lib/phone.ts` now accepts a leading 0 and normalises the one unambiguous case (11-digit local mobile → `+234…`). Deliberately narrow: a `+44` number passes through untouched rather than having a country code guessed onto it. 13 schema cases and 11 phone cases verified.
- Levels now says **"Choose all that apply"** — the cards look like a single choice, and a school running nursery through SSS should tick four.

**Pilot signup page at `/book-demo` (2026-08-31).** Public marketing page in the `(marketing)` group, framed as joining a free pilot rather than a generic contact form. Every marketing CTA now points at it: hero, final CTA, navbar "Start free", both pricing tier CTAs, both "Book a demo instead" links, and the attendance wedge.
- **⚠️ The endpoint does not exist.** `POST /api/demo-requests/` returns **404** — verified live and against the router registry, which registers no demo/pilot/lead route. The payload shape is an assumption too. Isolated behind one function (`features/pilot/api/demo-requests-api.ts`), one payload type and one endpoint constant, all marked TODO, so repointing at a real endpoint, a form service or a webhook is a single-file change. **The page will fail on submit until the backend lands** — this is a deliberate build-ahead, not a working funnel.
- **Public route, no token.** `PILOT_ENDPOINTS.DEMO_REQUEST` is in `client.ts`'s `PUBLIC_PATHS`, so a signed-in admin who opens the page doesn't attach their Bearer token to a marketing enquiry. Verified against the real `isPublicPath` logic.
- **Reuses the onboarding components rather than copying them**: `StateSelect` (the same 36+FCT list, 37 options confirmed in the built HTML) and `LevelsSelect` (the same five level values the rest of the app stores), wired through react-hook-form's `Controller` exactly as create-school does. Option values for roles, size bands and levels are derived from the data files inside the zod schema, so adding an option can't leave validation behind.
- **Phone is required and validated loosely on purpose.** It's prefilled `+234` and labelled "Phone number (WhatsApp)" because that's the follow-up channel. A marketing form should let a real number through in an unexpected format rather than argue with a prospect; the prefill and the label do more for correctness than a strict pattern would. `inputMode="tel"` gives the numeric keypad without stripping the leading `+`.
- **`(marketing)/layout.tsx` gained the Footer** its own TODO asked for, plus `pt-20` to clear the fixed Navbar. No double-up: the landing page composes Navbar and Footer itself and sits outside the group.
- **Left as anchors deliberately:** the two "See a sample report card" / "See how it works" wedge CTAs still scroll to the final CTA — they promise a look at the product, not a signup form.

**Optional links on teacher and parent invites (2026-08-30).** Backend commit `ff65937` added `class_arm_ids` to invite-teacher and `students` to invite-parent, both optional and both applied inside the same atomic call. Consumed on both forms.
- **The container was serving pre-pull code for four hours**, and the failure mode was invisible: DRF silently drops unknown fields, so the stale server returned **201 "Teacher invited successfully"** while assigning nothing — even `"class_arm_ids": "not-a-list"` came back 201. It read as "the feature isn't there" rather than "the process is stale". **After pulling backend changes, restart the container**; the autoreloader isn't catching them. Diagnosed by comparing container start time (18:33) against file mtime (22:11).
- **`class_arm_ids` is plural**, so one invite can seat a teacher on several arms. The picker is a new `ArmMultiSelect` rather than a change to the shared single-select `ArmPicker`, which 13 screens use.
- **It warns when an arm is already taken.** `assign_class_teacher` replaces an existing class teacher silently, and the invite path inherits that — so picking a held arm quietly removes someone. The arm payload carries `class_teacher`, so each row says who would be displaced. This is the one consequence on the form that unticking a box afterwards doesn't undo.
- **The arm section only appears for `class`/`both` types**, and ids are dropped if the admin switches to `subject` — the backend 400s that combination and creates nothing. Type is mirrored into local state via the radio group's own `onChange` rather than `watch()`, which trips `react-hooks/incompatible-library` (the same reason the selected-card styling uses `has-[:checked]`).
- **Relationship is per child, not per invite** — required server-side with no default, and a parent can be mother to one pupil and guardian to another. Students already added are filtered out of the search, since a duplicate rejects the whole invite rather than being skipped.
- **Verified live, all six paths:** teacher + 2 arms (201, both assigned), subject-type + arm (400), duplicate arms (400), parent + 2 children (201, correct relationships and primary flag), child missing relationship (400 from the nested serializer), duplicate child (400). Failed invites left **no user behind**, confirming the rollback. All 12 test users and their tokens deleted afterwards, and both arms returned to unassigned.

**Personal profile built (2026-08-30).** `/profile`, linked from the user menu, was a `ComingSoon` placeholder promising "account details, password, and notification preferences". It now shows what the school actually knows about the signed-in person, and nothing it can't back up.
- **Read-only by necessity as much as by choice.** `/api/users/` is POST-only and there is no self-update endpoint anywhere, so nothing here is editable. That settles the design: it's a page about your record, not an account-settings screen — the old placeholder's promise of password and notification controls described screens that don't exist.
- **Everything comes from the already-cached `/me`**, so the page costs no extra request. Account block (name, email + verified, phone, created), school block (school, subdomain, location, levels, and the *membership* join date, which differs from account creation for anyone invited), then one card per active persona — personas aren't exclusive, and this account is admin **and** teacher.
- Personas are read off the membership booleans, not the JWT's `personas` claim: the claim is baked at login and goes stale the moment someone gains a second persona.
- **Fixed a real pre-existing bug while here:** the topbar titled every detail route "Dashboard". It used `getNavItemByHref`, an exact-href match, so `/students/<id>` was headed "Dashboard" while the sidebar highlighted Students. Switched to `findNavItemForPath` (longest-prefix, the same rule the sidebar highlight already used). `/profile` isn't in the nav registry at all, so it gets an explicit `OFF_NAV_TITLES` entry.

**Search and notifications off the dashboard header (2026-08-30).** Both out of the MVP. Neither worked anyway, which is the stronger reason: `TopbarSearch` was an input with no handler and no results behind it (plus a ⌘K shortcut that focused it), and the bell's feed was hardcoded copy until it was emptied. A control that invites a click and does nothing costs more trust than the gap costs. Components kept in place rather than deleted, so restoring is re-adding two lines. Layout unaffected — `ml-auto` on the actions group already did the work the search's `flex-1` was doing.

**Unbuilt modules hidden from the sidebar (2026-08-30).** The 24 `soon` items were showing with a "Soon" badge; they're out of the MVP, so they're now hidden outright. Admin sidebar goes **52 items to 28**, and 10 groups to 6 — Operations (8 items) and Insights (2) disappear entirely, being wholly unbuilt. Teacher goes 16 to 9; parent and student to 6 each.
- **The `soon` flag was verified accurate in both directions before trusting it**, since the dangerous failure is hiding a screen that works: all 24 flagged items render only a `ComingSoon` placeholder, and all 40 unflagged ones are real pages. Neither list had an exception.
- **Filtered in `isVisible` (sidebar) rather than `itemAllowed` (access).** Putting it in `itemAllowed` was the first attempt and was wrong: that function also backs `canAccessPath`, so an old bookmark to `/timetable` would have hit *"This page isn't available to your account"* — blaming the reader's permissions for a feature that just doesn't exist. The routes still resolve and still land on the placeholder, which explains itself. What's removed is the invitation to click, not the page.
- `getNavItemByHref` and `findNavItemForPath` read the unfiltered registry, so the placeholder pages still resolve their own label and description, and the topbar still titles them correctly.

**Landing anchors never had targets (2026-08-30).** Reported as a regression from the custom-domain deploy; it wasn't. The navbar has always linked to `#product`, `#features`, `#pricing` and `#about`, and every "Book a demo" CTA to `#demo`, but **no element on the page carried an `id` at all** — confirmed by fetching the live HTML, where the only ids present were auto-generated Radix ones. Nothing to scroll to, on any host, ever. Added the five ids to their sections.
- **Each also needs `scroll-mt-24`.** The Navbar is `fixed`, so an anchor without scroll-margin lands with the section's own heading underneath the header — the fix that looks like it worked but didn't. `html` already had `scroll-smooth`.
- Footer's "Features", "Pricing" and "About" were `href="#"` and now point at the real sections. Six others stay `href="#"` because no such page exists (What's new, Blog, Contact, and the three legal pages). A link that scrolls the reader back to the top reads as broken, so those want real destinations or removal before launch.

**Page titles printed the brand twice (2026-08-30).** The root layout sets `template: "%s | SchoolOS"`, which appends the brand to every title. 79 pages also hardcoded it, so the build was emitting `<title>Dashboard — SchoolOS | SchoolOS</title>`. The auth pages were already correct (bare `"Log in"` → `Log in | SchoolOS`), which is what made the inconsistency visible. Suffix stripped from all 79; titles now read `Dashboard | SchoolOS`.
- **This was a scripted edit, against the standing rule not to bulk-rewrite TSX** — justified because it touches only a `title:` string literal, never JSX, and because all 79 were confirmed byte-identical in shape first (`title: "<NAME> — SchoolOS"`, zero exceptions, none outside a `title:` line). Verified three ways rather than trusted: every one of the 79 lines diffed against a pre-edit snapshot (79 matched, 0 mismatches), then a clean rebuild, then the **rendered** `<title>` read back out of the build output — 47 prerendered pages, 0 containing the brand twice.

**Landing page claims cut back to what ships (2026-08-30).** Em dashes removed from every piece of marketing prose except `HERO.subheadline`, which keeps one deliberately. The four `"—"` cells in `HeroResultsPanel` stay: they're empty-value placeholders in the mock results table, not prose, and blanking them would leave holes in the grid.
- **The bigger half was accuracy.** The page was selling a lot that doesn't exist, checked against the API rather than assumed. Removed: Paystack/Flutterwave (`PaymentSource` calls them "reserved slots", unused "until gateway integration lands"), every SMS and WhatsApp claim (no messaging backend at all, and `send_sms` grants nothing), installment plans (no such concept), "withhold cards for fee defaulters" (the defaulter list is real; nothing gates a report card on fees), bank-statement reconciliation, Excel export of fees (no endpoint, and the only CSV code in the app is the bulk-import flow), assignment resource sharing, and parent-to-school messaging. Each was replaced with something real and comparable rather than just deleted — waivers, receipts, the defaulter list, the parent portal, teacher notes.
- **`CapabilityGrid` was the worst of it**: headed *"Also included"* over six features, **none** of which are built. Now headed "On the roadmap" with a Soon badge on every item. A visible roadmap still sells; six false claims don't.
- **The hero itself claimed "collect fees online" and "keep parents updated automatically"** — a payment gateway and a notification system, neither of which exists. Reworded to "track every naira of fees" and "give parents their own login", keeping the em dash in place.
- **Left for a business decision, not a copy one:** the Growth pricing tier is almost entirely unbuilt (timetable, CBT, HR/payroll, admissions, online payments). Each now carries an explicit "(soon)", which is honest but makes the tier look thin against Starter. Transport was dropped from it entirely since it isn't on the near roadmap. Whether Growth should exist yet, or be repriced, is the owner's call.
- **Deliberately kept:** the FAQ's "Phone and WhatsApp support" — that's a human answering a phone, not a product feature, and the distinction matters. Likewise the NDPA data-export commitment, which is a policy statement rather than a UI claim.

**Nav is permission-gated (2026-08-30).** Persona gating was the only access rule the sidebar knew: `NavItem` declared `personas` and nothing else, so a restricted admin — a Bursar role holding only fee permissions — saw the **complete** 52-item admin sidebar and got a permission error on nearly every screen. Latent rather than live (every role in the database is a full 27/27 Owner), but the Roles editor is already shipped and clickable, so the first school to use it would have found this with no warning. **No backend work was needed** — `/auth/me/` already returns `admin.school_admin_role.permissions`, and `useHasSchoolPermission` was already reading it for 16 button-level checks; nav simply never got wired to it.
- **Permission qualifies the admin persona only.** Attendance and the results screens are `staffItem` (admin + teacher). Gating those on a permission outright would have stripped them from every *teacher's* sidebar — a teacher holds no admin role, so an admin permission has nothing to say about their access. `itemAllowed` returns early on any non-admin persona match.
- **Unknown is not denial.** Permissions arrive over the network, so there's a window on first login where the answer is "not yet". `PermissionSet` is `string[] | null`: null means allow, so the sidebar doesn't blank and refill. `[]` is different and real — a roleless admin genuinely has none (`school_admin_role` is nullable), and gets the gated items hidden. `useSchoolPermissions` is the single place that distinguishes the three states, so the sidebar, `RouteAccessGuard` and `useCanAccess` can't drift.
- **Only nine items are gated, and each was checked rather than assumed.** Every viewset was asked what it requires for `list`: just 8 endpoints require anything. Classes, subjects, attendance, scores, results, announcements, payments and grading are readable by any school member, so gating them would have hidden pages that work — the same "a literal that gates a render is a silent-failure site" trap. Gated: Students (`view_students`), Teachers + School Admins (`view_staff`), Parents (`view_parents`), Fees + Payments + Fee Structure (`view_fees`), Roles (`manage_roles`), Audit Log (`view_audit_logs`).
- **Verified:** 20 cases over the real nav registry — owner unchanged at 52 items and teacher unchanged at 16 (no regression), a Bursar keeping the three fee screens and losing the other six, a roleless admin losing all nine, and `canAccessPath` agreeing with the sidebar on every one including nested detail routes, so a hidden link isn't still reachable by URL.
- **Not done:** seven permissions gate nothing server-side (`delete_students`, `delete_staff`, `delete_fees`, `edit_staff`, `edit_attendance`, `export_fees`, `send_sms`) — grantable in the Roles editor and granting nothing. `edit_attendance` is the most misleading: marking is teacher-only by design, so no admin can ever mark a register whatever is ticked. None maps to a nav item, so gating was unaffected. Backend's call whether to implement or drop them.

**Bulk subject edit built (2026-08-30).** `PUT /api/subjects/bulk-update/` was the one backend capability a full route audit found unconsumed (130 routes; the other five unmatched were redundant detail routes). Settings → Subjects now has a **Bulk edit** mode: every field editable inline, plus row selection with *Mark core / Mark elective / Move to level* so the actual job — "these fourteen are core" — is three clicks instead of fourteen.
- **Drafts span every level, not just the filtered view**, so edits survive switching level tabs and one save can cover several levels. That creates a trap: a row edited under one tab can be filtered out of sight while still counting toward the save, or still blocking it. Both are reported as *"N not shown here"* / *"clear the level filter to see them"* rather than leaving the button dead with no visible cause — the same silent-failure class as `isSyntheticEmail`.
- **The endpoint reports every conflict as one unattributed `{detail}` string** for the whole payload, so a 40-row edit fails with no indication of which row. `validateDrafts` reproduces the uniqueness rules per row so errors land on the field that caused them. Only changed rows are sent, with only their changed fields.
- **It is deliberately stricter than the backend's own checks, because those are wrong.** The service exempts rows inside the submitted set from each other — which reads as permission to swap two subjects' names in one save — then saves row by row inside its transaction, so the first save collides with the second row's not-yet-changed name. **Verified live: a swap returns a 500 IntegrityError, not a 400**, and whether it fires depends on payload order. The UI blocks the swap up front and says to do it one save at a time. **Reported to the backend as a bug.** Case-sensitivity was checked the other way and left permissive — the constraint really is case-sensitive, and "arabic" alongside "Arabic" was accepted live, so validating case-insensitively would have blocked a legal edit.
- **Verified:** every error path probed live (duplicate ids, duplicate pairs, outside-set collision, bad level, empty list, id-only no-op); 15 unit cases over the diff/validation logic; a realistic 5-subject apply + revert against the real database, left exactly as found. Deactivated subjects are excluded from edit mode — the endpoint looks up active rows only and would reject the whole atomic call.

**Three dashboard mocks removed (2026-08-30).** The trial countdown was hardcoded — `getTrialStatus()` returned `{ isTrialing: true, daysLeft: 24 }` to every school, forever. So a **subscribed** school was told it was on trial, and an **expired** school — whose writes are already being refused — saw a comfortable 24-day countdown instead of a warning. The mock's own comment said billing wasn't built; it has been for two days.
- **Now derived from real data with no extra request.** `useAccessStatus` reads the school profile `useSchoolProfile` already fetches, which carries `access_status`, `trial_ends_at` and `subscription_ends_at`. Verified against the live payload plus five edge cases: subscribed, expired, ends-today, subscribed-with-no-end-date, and a teacher's response.
- **The expired state is now surfaced, which the mock could never do.** An expired school can't take a register, enter a score or record a payment — every write refuses. Both the sidebar and the dashboard header now say so, with a link to Subscription. Discovering that one failed save at a time is the outcome this prevents.
- **Non-admins get nothing, correctly.** The backend omits every billing field for a caller who isn't an active admin (verified: a teacher's `/schools/{id}/` response contains none of them), so `useAccessStatus` returns null and both widgets render nothing — "not yours to see", not "not set".
- **Two further mocks were fabricating school data outright.** `getUpcomingEvents` returned three invented calendar entries; `getNotifications` returned *"5 students have overdue fee balances"*, *"Second Term results are ready to publish"*, and — the same fiction again — *"Your free trial ends in 24 days"*. Indistinguishable from real: a school would have gone hunting for those five students. Both now return empty, so the widgets fall through to the honest empty states they already had. **A truthful blank beats a convincing fiction.** Events need a backend module that doesn't exist; notifications don't — arrears, publish-readiness and access status are all already fetched in this app and could drive a real feed client-side, which is worth doing as its own piece.

**Teacher notes on students built (2026-08-30).** A backend feature (`/api/student-notes/`) that had shipped with no frontend consumer. Free-form notes a teacher writes about a student, **persisting across class, session and teacher changes** — the point is handover: next year's teacher inherits context instead of relying on someone remembering to pass it on. Lives on the student detail page, which both `/students/{id}` (admin) and `/my-students/{id}` (teacher) render.
- **Every permission rule probed live with single-persona tokens before building**, because the model's rules are unusually asymmetric: any teacher may write about **any** student (not just their own class — deliberate, so a subject teacher's observation isn't gatekept by a current teaching relationship); only the **author** may edit, including against admins; delete is the author **or** an admin with `edit_students`; an admin without a teacher profile gets **403 on create** (confirmed).
- **Parents and students get `200` with `count: 0`, not a 403.** `visible_notes` returns an empty queryset for them, so a naive reuse on a family-facing screen would render "no notes" rather than an error. Documented on the endpoint constant, since that failure would be silent.
- **`/me.teacher.id` turned out to exist** — checked rather than assumed, having been bitten by the missing student id. It's the TeacherProfile id, which is what `note.author.id` holds, so "is this mine" is a direct comparison rather than a fragile name match. Added to `MeTeacherBlock`.
- **`author.id` is null once that teacher's profile is removed** (`author_name` is snapshotted so attribution survives). At that point nobody can edit the note and only an admin can clear it — `useNotePermissions` checks the null explicitly rather than comparing a possibly-undefined id, which would have made every note look editable to a non-teacher.
- **A plain textarea, not TipTap.** The backend stores unformatted text; a rich editor would imply formatting nothing renders. Line breaks are preserved (`whitespace-pre-wrap`) since they're the only structure a note has.
- **Each note shows the class the student was in *when it was written*** — on an older note that's the point, since it says which year and whose vantage the observation came from.
- **Types went to `types-notes.ts`, not `types/notes.ts`** — `students/types.ts` is a plain file, so a sibling `types/` directory would make the module ambiguous. Matches onboarding's existing `types-review.ts`.

**Class arm / subject deactivation consumed (2026-08-30).** The backend stopped cascade-deleting history: deleting an arm or subject that has scores, attendance, results, enrollments or offerings against it now **deactivates** the row (`is_active: false`) instead of removing it. Both outcomes return 204 and the body doesn't say which happened.
- **Verified live before building, not taken from the handoff.** Created a second arm, gave it a subject offering, deleted it: 204, still listed in `GET /classes/` with `is_active: false`, still retrievable by id, and `PATCH` / `assign-class-teacher` refused with *"Cannot update a deactivated class arm."* Also confirmed `is_active` appears on nested arms, on `/subjects/`, on the arm detail, and on the `subject` nested inside assignments and offerings — but **not** on the flattened `class_arm_id`/`arm_name` those rows carry, exactly as documented. Test data removed afterwards.
- **One choke point covered thirteen screens.** Every arm picker in the app goes through `buildArmOptions`, so a new `pickableArms` (real **and** active) applied there filtered deactivated arms out of enrolment, promotion, attendance, score entry, broadsheet lock, leaderboard, remarks, trait rating, arrears, add-student and teaching assignments at once. `realArms` deliberately keeps returning deactivated arms — the split between the two is the entire point: **management screens must list them, pickers must not offer them.**
- **A missing `is_active` means active.** `isActiveArm`/`isActiveSubject` test `!== false`, so a response predating the field reads as live. Defaulting the other way would have emptied every picker in the app the moment a stale backend answered.
- **`soleArmId` had a subtle hole:** it fell back to `klass.arms[0]` for a class with no real arms, which would hand back a *deactivated* placeholder. Now it searches for an active one and returns null if there isn't one.
- **Delete toasts said "Removed", which the UI then contradicted** — the row reappears a moment later wearing a Deactivated badge, because `useMutationWithToast` already invalidates (so checklist item 5, "refetch after delete", needed no work). Now "Removed from active use", true whichever path the backend took. The arm delete confirmation also explains the two outcomes rather than only warning about enrolled students.
- **Checklist items 5 and 6 were already satisfied by existing architecture** — the shared mutation helper invalidates on success, and `getErrorMessage` surfaces `detail` verbatim, so the new 400s ("Move them first", "Resolve them first") already render as written.
- **Verified the split with a fixture** covering an active arm, a deactivated arm, an arm with the field absent, an active placeholder class and a deactivated placeholder class — pickers exclude the dead ones, management keeps them, `soleArmId` returns null rather than a dead id.
- **Two follow-ups reassessed rather than built on assumption.** The handoff suggests badging deactivated arms on the subject-assignment and class-arm-subject history screens. **That case is unreachable:** those screens are scoped to an arm chosen from `buildArmOptions`, which now excludes deactivated arms — so a deactivated arm's rows can never render there, and the join the handoff proposes (or the extra backend field) would buy nothing. Deactivated **subjects** on an active arm *are* reachable, and now carry the badge on `SubjectCoverageRow`: without it a dead subject reads as a live one that merely lacks a teacher, when in fact no teacher can be assigned and no score entered against it.
- **The class-level 400s needed no new plumbing** — `useMutationWithToast` → `getErrorMessage` already shows `detail` verbatim, and those messages name the offending arms and the next action. What *was* stale is the confirmation copy: "This removes the class and any arms" described the old cascade behaviour, which is precisely what this backend change stopped doing. It now says deletion only works while a class is unused, and that a refusal changes nothing.

**Domains corrected and tenant-root routing added (2026-08-29).**
- **`NEXT_PUBLIC_SCHOOL_DOMAIN` was `schoolos.com`, but the backend computes `School.subdomain` as `{slug}.myschoolos.io`** (confirmed live: `fgc.myschoolos.io`). That value drives `buildSchoolUrl`, `getCurrentSchoolSlug` and `resolveNextStep`'s apex check — so the post-login tenant handoff was pointing at a domain that isn't ours. Fixed in `env.ts`'s default, both env files, `slug-field.tsx`'s preview, and the stale `schoolos.com` in the root layout's `metadataBase` and the footer's support address. The API base URL's commented-out Railway host was replaced with `https://api.myschoolos.io`. The one remaining `schoolos.com` in the tree is the deliberate historical note in `is-synthetic-email.ts`.
- **Tenant roots now redirect to `/login` server-side**, so the apex keeps serving the landing page and `fgc.myschoolos.io/` goes straight to login with no flash of the wrong page.
- **It's `src/proxy.ts`, not `middleware.ts`.** Next 16 deprecated the `middleware` file convention and renamed it to `proxy`, with the export renamed to match (`node_modules/next/dist/docs/.../upgrading/version-16.md:625`). There is no `middleware.md` in this version's docs at all — only `proxy.md`. The old name still works but warns, and `proxy` runs on the **nodejs** runtime; edge is explicitly unsupported there. Exactly the case `AGENTS.md` exists to catch. The build confirms it as `ƒ Proxy (Middleware)`.
- **The apex/tenant decision is shape-first, not config-first — and that was a bug fix, not the original design.** The first version asked "does this host end in `.{SCHOOL_DOMAIN}`?", which reads well and fails silently: with the env var still set to the old `schoolos.com`, `fggc.myschoolos.io` matched nothing, fell through the "unrecognised host" branch to *apex*, and served the landing page. No error, no log — just the wrong page, which is exactly how it was reported. Now `lib/tenant/is-apex-host.ts` treats **any host with three or more labels as a tenant** unless it's explicitly known otherwise (localhost/`lvh.me`/`127.0.0.1`, `www.`, the configured apex, or a platform suffix like `*.vercel.app`). Config still adds apexes; getting it wrong no longer breaks the common case. **Verified across all three env states — correct value, stale value, and empty — 13 host cases each.**
- **`*.vercel.app` and friends stay apex** so a preview deploy renders its own landing page rather than bouncing to `/login`; the redirect is a convenience, not a security boundary. `matcher: "/"` keeps it off every other path, which the docs warn is how auth logic ends up blocking CSS and JS.
- **This was the third silent-failure-on-stale-config bug in two days** (after `isSyntheticEmail`'s hidden button and the templates trailing slash). The pattern is identical each time: a literal or exact-match that *gates* behaviour, going stale, and failing by doing nothing rather than erroring. Prefer the loosest match that is still correct, and make the fallback the safe direction rather than the silent one.
- **Verified 12 host cases in a harness before wiring it**, then live with real `Host` headers: apex/www/localhost/`lvh.me`/vercel → 200; `fgc.myschoolos.io` and `gcu.lvh.me` → 307 to `/login`; `/login` and `/dashboard` on a tenant host untouched at 200.

**Platform admin panel built (2026-08-29).** `/platform` was a static "coming in a future phase" card **with no auth guard on it** — a dead end that was also publicly readable. It's now a full staff console. Every capability claim below was probed with a real Super Admin token first; several are invisible from source.
- **It is its own app surface, not a mode of the dashboard.** A platform admin's token carries no `school_id` and no `membership_id`, and **`GET /auth/me/` 403s for them** — which the entire `DashboardShell` hangs off. Worse, `useNavGroups` falls back to `["admin"]` on an empty persona list, so reusing that shell would have rendered them the *complete school-admin sidebar* with every link 403ing. Hence `src/app/platform/layout.tsx` + `PlatformShell`, a sibling of `DashboardShell`.
- **Reuse was aggressive where it was safe.** `AuthGuard`, `PortalContainerProvider`, every `components/ui/*` and `shared/*`, all of `lib/text/*`, and the whole sidebar sub-component tree (`SidebarNavGroup` and below, `useSidebarAccordion`, `isNavActive`) are prop-driven and imported unchanged. Only `AppSidebar`/`AppTopbar` reach into school state, so those two got thin platform equivalents. **`PLATFORM_NAV_GROUPS` is deliberately NOT registered in `NAV_GROUPS`** — that registry is persona-filtered for school members and has no concept of a platform admin.
- **The audit log is reused almost whole.** Its type already carried `school` and `school_name`, and the API layer has no school id in it — the only blocker was `enabled: !!schoolId`. A `usePlatformAuditLogs` variant drops that gate; filters, the 82-action catalog, timeline, skeleton and empty state are untouched. Rows gained an **opt-in** `showSchool` badge rather than changing `cleanTargetRepr`, whose `" @ SchoolName"` stripping the school-side log still depends on.
- **No `--shell-*` CSS vars are set.** Every consumer reads them as `var(name, fallback)`, so the console resolves to the fixed SchoolOS pine/amber — the right look for a surface that belongs to no school. Verified rather than assumed.
- **Extend-access is two guided dialogs, not one form.** The endpoint takes three optional fields but **rejects a price unless a subscription window exists or is set in the same call**. "Extend trial" (date only) and "Activate subscription" (date **and** price together) make that invalid combination structurally unreachable. Confirmed live: the bare-price payload 400s, and both dialog payloads work — a school went `expired → trialing → has_active_access: true`, and another `→ subscribed` with `price_is_locked` flipping to `true` in the financials rollup.
- **Three latent bugs fixed on the way:** `login-view.tsx` sent an already-signed-in platform admin to `/dashboard` (the school shell); `clearAuth()` never cleared `useSchoolStore`, so a stale `currentSchool` made `getSchoolId()` return a school for a platform admin and un-gated queries they can only 403 on; and `/platform` had no auth guard. Also added `user_id` to `decodeToken` — it's in every JWT but was never decoded, and it's the *only* way a platform admin can identify themselves given `/me` refuses them.
- **Honest scoping, from probing rather than guessing:** `POST /platform-admins/` returns **405**, so the Staff screen is read-only and says platform admins are made with `createsuperuser` instead of showing an Add button that can't work. `PATCH /schools/{id}/` and `update-capacity` both 403 for staff, so the school detail is read-only apart from access. **The four people directories don't expose which school a person is at**, so the Directory screen requires picking a school rather than showing an unattributed merged list — a real backend gap, noted below.

**All three backend asks landed, and both portals are now complete (2026-08-29).** Verified live with parent-only and student-only tokens before writing a line — the asks in `docs/asks/parent-portal-gaps.md` are all shipped, plus two of the "smaller/optional" items nobody explicitly promised.
- **Attendance is open to both personas.** `GET /api/attendance/?student=` returns real rows (parent: 3 for their child; student: 1 for themselves), and `daily-summary` works with an explicit range. Both `/child/attendance` and `/my/attendance` were `ComingSoon` placeholders and are now real screens sharing one `AttendanceRecordView`: rate + per-status counts + every marked day, with the note surfaced (that's where *"Student is sick"* lives, which is the entire point of an excused day to a parent). **`daily-summary` defaults to the trailing 7 days**, so a student whose last mark was a fortnight ago gets `[]` unless a range is passed — the screens pass term bounds via a new `useTermDates`.
- **Payments and receipts are open.** `GET /api/payments/` now 200s for both personas, so `canViewFees={false}` became `canViewFees` in both fee screens — `PaymentHistory` and the receipt download were already built and just gated off. As predicted, a one-line change on each screen.
- **`/me` now carries the student's own `id`.** `useMyStudentId` dropped from ~45 lines to a field read. The old version fetched the student's entire class arm and found the row matching their `user.id` — which meant **downloading every classmate's name and email to answer a question about one student**. That incidental PII exposure is gone, which was the real argument for the ask, not convenience.
- **Also landed unasked:** `enrollment-history` and the full `students/{id}/` profile are now readable by parents and students (both verified 200). Not yet consumed — the child-profile screen still builds from the `StudentListItem` nested in the ledger/report-card. Worth revisiting if a parent should see medical fields for their own child.
- **`?student=` is not optional for a parent with several children** — without it the list interleaves every child's rows with no way to tell them apart. Documented on the endpoint.
- **A stale `.next` produced 404s on every two-segment route** while `/dashboard` served fine, immediately after a `next build`/`npm run dev` collision. Same symptom as 2026-08-27. Killing the server, clearing `.next`, restarting fixed it — the code was never wrong. Worth recognising fast: nested-only 404s with a clean log is a manifest problem, not a routing one.

**Route audit re-run against the live resolver (2026-08-28, end of day): 118 of 128 consumed, and nothing is accidentally missed.** Re-run after the day's backend pulls (125 → 128 routes) and after wiring bulk import + update-capacity. The 10 unconsumed break into four groups, each verified rather than assumed:
- **4 platform-admin routes** — `platform-admins/` (+detail), `schools/financials/`, `schools/{id}/extend-access/`. All gated on platform permissions (`view_platform_analytics`, `manage_platform_schools`); they belong to the platform panel, which is a separate initiative with its own persona.
- **4 detail-retrieves whose list already returns the identical record** — `audit-logs/{id}/`, `class-arm-results/{id}/`, `result-remarks/{id}/`, `subject-result-submissions/{id}/`. **Verified this time instead of repeated as an assumption:** none of the four viewsets defines `get_serializer_class`, so `retrieve` serializes through the same class `list` does. Fetching them would return what we already hold.
- **`academic-periods/` list** — periods arrive nested inside `academic-sessions/`, which is how `buildPeriodOptions` reads them.
- **`subjects/bulk-update/`** — deliberate; per-record PATCH is preferred.
- **Method-level check too, since a path diff misses those:** every write-capable route (18 of them carrying PATCH/PUT/DELETE) is consumed except `subjects/bulk-update/`. No orphaned verb on a path we already call.

**Subscription & Billing screen + self-service capacity (2026-08-28).** Three billing routes landed in the backend during the day (route count 125 → 128): `POST /schools/{id}/update-capacity/` (school admin, `manage_school_settings`), plus `POST /schools/{id}/extend-access/` and `GET /schools/financials/` (both platform-only, left for the platform panel). **I had told the backend dev capacity wasn't editable via the API — that was wrong, and wrong because I was quoting a route audit taken before his pull.** A stale audit reads exactly like a current one; re-run it before making a claim from it.
- **`/settings/subscription` was a `ComingSoon` placeholder and is now a real screen**: access status badge, trial/subscription end date, per-student price, and the capacity control. Deliberately narrow — there's no gateway, no plan-change flow and no invoice list on the backend, so it shows the school's real state and the one thing they can change. The nav description promised "plan, billing details, and invoices" and now names only what exists.
- **The prorated charge is shown BEFORE committing**, at the backend dev's request, because it's the real figure the school gets invoiced. That required duplicating `UserService.update_student_capacity`'s formula client-side (`estimate-proration.ts`) — the authoritative number only exists in the *response*, by which point the `CapacityAdjustment` is already recorded. **Cross-checked against the backend across five cases including both boundaries (0 days, exactly 90 days) — identical.** The one divergence is an exact `.5`, where Python's `round()` is banker's (→0) and JS's is half-up (→1): a ₦1 difference, documented in the file rather than papered over, and the response's own `prorated_amount` is shown afterwards as the authoritative figure.
- **No charge is stated explicitly** for a decrease or a change during trial, since the backend records no adjustment in either case. Left unsaid, "will this cost me?" becomes the reason a school never right-sizes its capacity.
- **Billing fields are optional, not nullable, on `SchoolDetailResponse`** — `_user_can_see_billing` omits them entirely for a non-admin, so absent ("you can't see this") and null ("not set") are different facts. The screen handles the former with its own message rather than rendering blanks.
- **`access_status` is `"trialing"`, not `"trial"`** — verified against `accounts/enums.py` rather than assumed from the UI copy, and there is no `suspended` value.

**My Students for teachers (2026-08-27) — a capability the backend always had and the frontend never exposed.** `CanViewStudents` admits *any* teacher to `students/` and `students/{id}/`, and `CanEditStudentProfile` lets them PATCH — verified live with a teacher-only token: the directory, the full detail (allergies, blood group, genotype, chronic conditions, emergency medications, guardians) and enrollment history all return 200, and PATCH is accepted. But `/students` is an `adminItem`, and because `findNavItemForPath` matches longest-prefix, that one item also governed `/students/{id}` — so a teacher could reach none of it.
- **A second route rather than opening the directory.** `/my-students` (+ `/my-students/{id}`) is `teacherItem`-gated and sits beside My Classes. Letting teachers into `/students` instead would have been one line, but it opens the *school-wide* roster — and a roster carries medical data. Scoped to the arms in `/me` instead, which costs nothing extra. `StudentTableRow`/`StudentsTable` gained a `basePath` prop so both routes share one table.
- **The detail page needed no changes** — `useCanEditStudent` already mirrored `CanEditStudentProfile` (admin with `edit_students`, or any teacher), so a teacher gets the same per-card Edit an admin does.
- **`MedicalAlerts` is new and shown to everyone.** Allergies, chronic conditions, emergency medications and disabilities were rendering as four cells among eighteen, in the same grey as favourite food. A teacher opening a student mid-lesson is asking one question, and "Allergic to peanuts" styled identically to a hobby is a safety problem rather than a styling one — so populated fields now surface as a banner above the fold. It renders nothing when all four are empty, which is what stops the alert becoming wallpaper. Blood group and genotype are deliberately excluded: always-present reference data would dilute a banner that should mean "there is something here you must act on".
- **Gating re-verified:** `/my-students/*` teacher-only, `/students/*` admin-only, neither leaks; admin sidebar unchanged at 48 items, teacher 12 → 13.
- **Then the detail page had to be gated per action, because reusing it exposed four things a teacher 403s on.** Probed each with a teacher token: `PATCH /students/{id}/` → **200** (edit is genuinely theirs, via `CanEditStudentProfile`), but `POST enroll/` → **403**, `POST reissue-password/` → **403**, `POST parent-student-links/` → **403**, and `GET /parents/` → **403**. All four were ungated in the UI — "Move class", "Reissue password", "Link parent", "Unlink", and the parent-name link into the admin directory would all have been visible and then failed on click. Now gated on the permission the backend actually checks: `edit_students` for enrol/reissue, `add_students` for both link and unlink, `useCanAccess("/parents")` for the link out. `useHasSchoolPermission` reads `me.admin.school_admin_role`, so it is correctly false for any teacher *and* for an admin whose role lacks the string.
- **The "Back to students" link was a dead end for teachers** — it pointed at `/students`, which RouteAccessGuard refuses them. Now resolves to `/my-students` for anyone who can't open the directory, with matching copy.
- **`StudentProfileCards` extracted** (the three read-only field cards) to bring the page back under 150 after the gating; a real seam — those are the stored-profile fields sharing one PATCH, as against the enrolment/results/parent-link/account blocks that each carry their own permission and endpoint.
- **The lesson worth keeping:** reusing an admin screen for a lower-privileged persona is not free. The *page* was reachable, but four of its controls were not, and nothing in the type system or the build says so — only asking the API as that persona does.

**Full route audit against the live URL resolver (2026-08-27), Docker up.** Previous audits diffed static source; this one enumerated Django's actual resolver (125 routes, 124 after dropping the `/api/` root) and diffed it against every path literal in `lib/api/endpoints/`. **122 of 124 consumed.** It found one real bug:
- **`/api/classes/templates` and `/api/subjects/templates` were declared without their trailing slashes**, under a comment asserting that was "the confirmed backend contract". The live router says both take one. `APPEND_SLASH=True` was quietly 301-redirecting each call and axios followed, so onboarding *worked* — at two round trips per load, and one production setting away from breaking entirely. `APPEND_SLASH=False` is common hardening, and turning it on would have 404'd onboarding's class and subject template steps with no obvious cause. Both fixed and verified against the resolver. **This is exactly what PROJECT.md's "preserve trailing slashes exactly" rule exists to prevent — and a comment claiming something was verified is not the same as it being verified.**
- **The 8 genuinely unconsumed routes are all deliberate:** four `{id}/` retrieves whose list already carries the record (`audit-logs`, `class-arm-results`, `result-remarks`, `subject-result-submissions`), `academic-periods/` (read nested in sessions), `subjects/bulk-update/` (prefer per-record PATCH), and the two `platform-admins/` routes (separate initiative).
- **Filters were audited too**, since a path diff misses them: every backend `filterset` param was enumerated and compared against what the frontend sends. The only unconsumed ones are `created_at_after/before` on the Students/Teachers/Parents/Admins directories — a "who joined between these dates" filter. Students already has the more meaningful `date_of_admission_after/before` wired; the others are a genuine but minor gap.

**Student portal built (2026-08-27) — and the "blocker" turned out not to be one.** Docker came back, and probing with a real student-only token overturned the standing assumption that a student portal was impossible without a backend change.
- **A student *can* derive their own `StudentProfile.id`.** `/me` gives `user.id` + `current_class.class_arm_id`; `GET /api/class-arms/{arm}/` is readable by a student (verified live, 200) and returns the roster with each entry's profile id beside its user id. Matching on `user.id` yields the caller's own id — `useMyStudentId`. The roster is neither capped nor paginated (`AcademicService.get_class_arm_detail`), so it holds at any class size. **The cost is real and documented:** finding yourself means downloading every classmate's name and email. Nothing from that list is displayed, but the request happens — which is now the actual argument in the backend ask, reframed from "we're blocked" to "we're over-fetching classmate PII to answer a question about one student".
- **Verified live with a student-only token, not inferred:** `/students/{self}/fees/` → 200; `report-card/` and `report-card/pdf/` → 403 `{"detail":"This report card is not yet available."}` (the pre-publish state, so the PDF download will work once an arm is locked); `/class-arms/{arm}/subject-assignments/` → 200, carrying **who teaches each subject**; `/attendance/` → 200 with an empty list; `/students/{self}/` → 403.
- **Screens:** `/dashboard` (class card, snapshot tiles, term trend, subject breakdown, fee progress, notices), `/my/results` (report card + PDF download), `/my/subjects` (offerings joined to assignments — a subject with no teacher shows the subject, not a gap), `/my/fees` (ledger + progress), `/my/attendance` (`ComingSoon`, same backend gap as the parent's).
- **Six components turned out to be persona-neutral and moved to `features/academic-record/`** — `RecordSnapshot` (was `ChildSnapshot`), `PerformanceCard`, `PerformanceTrendChart`, `FeeProgress`, `SubjectPerformance(+Card)`, `DownloadResultButton`, and `usePerformanceTrend` (was `useChildPerformance`). They describe *one student's record*, not a parent's view of it, so a student screen importing them from `features/parent/` would have been backwards coupling.
- **Teacher emails are deliberately not rendered** on My Subjects even though the endpoint returns them: a subject list isn't a contact directory, and student→staff email isn't a flow this app has decided on.
- **Nav gating re-verified programmatically:** `/my/*` is student-only, `/child/*` parent-only, neither leaks to the other, and the admin (48) and teacher (12) sidebars are byte-identical to before.

**Reissue Password was invisible on every student (found and fixed 2026-08-27).** Reported as "did we remove it?" — no: `isSyntheticEmail` (`features/students/lib/`) tested for `@internal.schoolos.com`, but the backend generates `@internal.myschoolos.io` (`UserService._generate_student_email`). The domain changed at some point and the frontend literal went stale, so the check returned false for **every** student and the button never rendered — the admin action was unreachable from the UI entirely. It failed silently precisely because it *gates* a render: nothing errored, the affordance just wasn't there. The same helper now also hides the placeholder address on the parent's child-profile screen, where a stale check meant showing a parent a fake address as if it were a way to contact their child. **Fixed by matching the `internal.` subdomain (`/@internal\.[^@]+$/i`) rather than a full host literal** — anything under `internal.` is a placeholder by construction, so the next rename can't silently hide the button again; verified against seven real/synthetic/legacy/case cases. The stale domain was also corrected in two comments, `API.md`, and the root `CLAUDE.md`, all of which repeated it. **Lesson worth keeping: a literal that gates whether UI renders is a silent-failure site — prefer the loosest match that's still correct.**

- **Confirmed blocked, and deliberately not faked:** payment history and receipt download (`PaymentViewSet` gates `list`/`retrieve`/`receipt` on `view_fees`, which hard-requires `is_admin`), attendance, and enrollment history. A parent can therefore see that a fee is settled but not when it was paid or download proof — an odd half-position worth closing, and ask #3 in the doc above.

**Every note and notice claimed it had been edited (2026-09-01).** Reported on the
teacher dashboard's student notes; the same bug was sitting on announcements.
Both read `updated_at !== created_at`, which is never false: Django sets the two
with **separate `timezone.now()` calls** — `auto_now_add` and `auto_now` each run
their own `pre_save` during the same insert — so a row is born with the pair
microseconds apart. **Confirmed against the real database rather than inferred:**
the one untouched student note had a 40µs gap, and all three untouched
announcements 23–390µs. Every record ever written carried "· edited".
- Fixed with a tolerance in one shared `lib/text/was-edited.ts`, not per-screen —
  the two call sites had already drifted into being two copies of the same
  wrong line, and any future `created_at`/`updated_at` pair from this backend
  has the same property.
- **One second**, which is ~25,000x the observed gap. Both timestamps are
  computed in Python inside a single `pre_save` pass, so no network or DB
  latency widens the real gap; and nobody writes, re-reads and saves an edit
  inside a second. An unparseable timestamp yields `NaN`, whose comparisons are
  all false, so a malformed value reads as "not edited" rather than mislabelling.
- Not a backend change: the gap is an artifact of how the rows are written, and
  only the frontend claims to read meaning into it.

**Pricing collapsed to one plan plus the pilot (2026-09-01).** Was three tiers at
₦400 / ₦350 / custom. Now **₦1,000 per student per term**, one plan, with the
first 90 days free.
- **Starter is gone as a tier, deliberately** — it was the user's own open
  question and the answer is no. The backend has one product with two access
  states, `trialing` and `subscribed` (`School.access_status`), and **no feature
  differs between them**: a trialing school has everything, an expired one loses
  writes. So a free tier beside the paid one would have listed identical
  features and invited "what am I giving up?", whose honest answer is "nothing,
  only time". That's an onboarding step, not a plan.
- **So the free period is the pilot**, which is where the whole funnel already
  pointed (`/book-demo`, `data/pilot.ts`, whose eyebrow already read "Free
  pilot"). Two panels rather than a ladder: price left, pilot right — a pricing
  section that leads with "free" and makes you hunt for the number reads as
  evasive, and left-to-right the pair states the entire offer in one line. The
  pilot panel shows **no price, not even ₦0**, since a zero beside the ₦1,000
  would read as a cheaper product when it's the same one, free for a while.
- **₦1,000 / 90 days is what the backend already models**, not a new convention:
  `DEFAULT_PRICE_PER_STUDENT_NAIRA = 1000` and the capacity proration divides by
  90 (`students_added * price_per_student * days_remaining / 90`). The two must
  move together — the landing page is the only place the figure is public.
- **Roadmap items were dropped from the card, not relabelled.** Carrying five
  "(soon)" lines is what made the old Growth tier look thin; `CapabilityGrid`
  already presents them under "On the roadmap" with a Soon badge.
- **`PRICING_NOTE` was quietly wrong and was corrected while here.** It said
  billing is on active students "enrolled and attending this term". Billing is
  on the **declared `student_capacity`** — that's what the proration charges and
  what `get_schools_financial_summary` projects from. The note now says so and
  points at Settings › Subscription, where a school can change it.
- The FAQ's cost answer and `PRICING_TRUST` carried the old figure too. The
  FAQ's "often less than printing report cards manually" comparison was dropped
  rather than repeated at 2.5x the price.
- **Verified in the built output**, not just in source: the rendered landing page
  has ₦1,000, "One plan. One price", "Free for 90 days" and "Join the pilot",
  and zero occurrences of ₦400, ₦350, Growth, Enterprise, "Most popular" or
  "Up to 200 students". Clean `tsc`, `eslint` and `build`.
- **The 90 days now matches the backend** (corrected 2026-09-02). When this
  shipped, `create_school` still granted `timedelta(days=30)` and it was logged
  as a gap. The same pull that brought S3 changed it to **90 days**, so a
  self-signup at `/signup` now gets exactly what the page promises. Gap closed;
  nothing to do.

**The admin dashboard greeted the school, not the person (2026-09-01).**
`DashboardContextHeader` read `{greeting()}, {school?.name}` — "Good morning,
Grace Academy 👋" — which addresses the building. Now the signed-in person's
first name, matching what the teacher home already did.
- **Costs no extra request.** `/me` is already in cache on every school screen —
  the shell's nav gating goes through `useSchoolPermissions`, which is
  `useMe()` — so this is a cache read, the same reasoning `TeacherHome` records.
- **Falls back to the bare greeting** while `/me` is in flight, rather than
  rendering a comma with nothing after it.
- **Nothing is lost by dropping the school name**, and that was checked rather
  than assumed: it still renders in the sidebar header and in the topbar's
  `SchoolSwitcher` — the latter being the one that survives a collapsed sidebar.
- **`greeting()` was four byte-identical copies** (admin, teacher, parent,
  student). Now one `lib/text/greeting.ts`, the same consolidation `TermBadge`
  and `NoCurrentTermNotice` got. It deliberately returns the greeting alone and
  never "greeting, name", so each caller keeps its own in-flight fallback.

**File upload wired to S3 (2026-09-02).** The backend shipped a `storage` app
(commit `04be93e`) doing direct browser-to-S3 upload; the frontend's logo and
photo fields were still paste-a-URL text boxes carrying a *"restore file upload
when hosting is ready"* TODO. They now upload real files. Contract read from
`storage/{views,services,serializers,urls}.py` and `accounts/serializers.py`,
cross-checked against the backend's own `docs/storage.md`.
- **It arrived as a silent breakage, and that was the urgent half.** The models
  went `School.logo` → `logo_key` and `StudentProfile.photo` → `photo_key`, so
  `SchoolBrandingUpdateSerializer` and `StudentProfileUpdateSerializer` no
  longer accept the field names the frontend was sending. **DRF drops unknown
  fields silently**, so saving a logo returned `200` and changed nothing. Same
  class as the stale-`ff65937`-container bug: a success response for work that
  never happened.
- **Three steps, and the order is the whole contract.** `POST
  /api/presigned-upload/` issues a *reservation*, not an asset; the file goes
  straight to S3 (the backend never sees the bytes); only after S3's 204 may the
  key be attached via PATCH, where the backend HEADs the object before saving.
  A dropped upload means the PATCH simply never happens, which is the correct
  failure — so `useImageUpload` calls `onUploaded` only after the S3 POST
  resolves.
- **The S3 POST uses bare `fetch`, not `apiClient`, deliberately.** The axios
  instance attaches `Authorization: Bearer` to everything not on the public
  list — through it, every logo upload would ship a SchoolOS JWT to Amazon.
  Using a different client is what actually guarantees it, rather than a comment
  saying not to. No `Content-Type` header is set by hand either: the browser
  must generate it for the multipart boundary, and the policy's own
  `Content-Type` condition is satisfied by the form *field* in `fields`, which
  is a different thing from the request header.
- **A generation counter, not a boolean, guards the abandon rule.** Picking B
  while A is still uploading must not save A's key — and A's promise can resolve
  last. Each pick increments a ref; a step resolving against a stale generation
  drops its result. The in-flight request is also aborted so the bytes stop.
- **The form field holds a KEY and defaults to `undefined`, not to the current
  URL.** Three states: `undefined` omits `logo_key` from the PATCH (untouched),
  `null` clears it, a string sets it. The old `logo?.trim() ? … : {}` collapsed
  the first two, so *removing* a logo silently did nothing. Seeding the field
  with the response's `logo` would be worse still — that's a presigned read URL,
  not a key, and the backend's HEAD would 400 it.
- **Save is disabled while bytes are in flight** on all four forms. Saving
  mid-upload would PATCH the *previous* key, which reads as the upload having
  quietly done nothing.
- **An uploaded student photo would have been invisible.** Every student avatar
  read `user.photo` — `User.photo_key`, a different column with **no attach
  endpoint anywhere in the API** — while the upload writes `StudentProfile.
  photo_key`, surfaced as the top-level `photo` that `StudentProfileListSerializer`
  gained in the same commit. The photo would have saved correctly and never
  appeared. All six avatar sites now go through `studentPhoto()` (directory row,
  detail page, attendance register, class-arm roster, parent's child profile),
  which prefers the student's own and falls back to the user's. Staff, admin,
  parent and announcement avatars still read `user.photo`, correctly — those are
  User records with no StudentProfile.
- **Read URLs expire after an hour** (`S3_PRESIGNED_READ_EXPIRY`), and the
  school store persists to `localStorage` — so a tab reopened the next morning
  holds a URL that now 403s. `SchoolLogo` and the switcher's avatar render raw
  `<img>` and had no error handling, so that renders the browser's broken-image
  glyph in the sidebar and topbar: a stale link reading as a corrupted logo.
  Both now fall back to the initial, and both track **which URL failed** rather
  than a boolean — a `useState(false)` + reset-effect pair is the obvious
  version and is exactly what `react-hooks/set-state-in-effect` rejects. Self
  healing, since `useSyncSchoolData` refetches on mount and focus.
- **`user-photos` is accepted by the presigned endpoint and deliberately not in
  `UploadPrefix`.** There is no attach endpoint for `User.photo_key`; offering it
  would produce an orphaned S3 object and nowhere to put the key.
- **NOT VERIFIED LIVE — the backend cannot boot.** `config/settings/base.py:161`
  reads `AWS_ACCESS_KEY_ID` through `config()` with no default, and neither
  `.env` nor `.env.example` carries the four AWS keys, so `school_os_web` exits 1
  on `UndefinedValueError` before serving anything. Clean `tsc`, `eslint` and
  `build`, but not one presigned POST has been issued. First thing once it
  boots: upload a real logo and confirm the 204, the key shape, and that the
  PATCH's S3 HEAD passes. See the gap below.

**Login on the apex flickered through three destinations (2026-09-02).** Reported
as: sign in from the landing page and the URL goes `myschoolos.io/dashboard` →
subdomain → `/auth-handoff` → subdomain again; entering via the subdomain
directly shows none of it. **Not the hand-off's fault** — it was a race on the
apex side, and the hand-off was merely the thing that eventually won.
- **`applyAuthTokens` writes to the auth store synchronously; the redirect is
  two awaits away** — `getSchoolDetail`, then `getOnboardingStage` inside
  `resolvePostAuthPath` for an owner. `LoginView`'s already-signed-in guard
  watches `tokens`, so it fired the instant they landed and `router.replace`'d
  to `/dashboard` **on the apex**, mounting the whole `DashboardShell` (and its
  `/me`, profile and sessions queries) for the few hundred ms before
  `window.location.href` threw it away. Simulated the real ordering: **three**
  apex redirects before the hand-off, one hop after the fix.
- **Fixed by scoping the guard to its actual purpose.** It exists for someone
  who *arrives* at `/login` already signed in; a session appearing while the
  form is on screen belongs to `useLogin`, which may still be deciding where to
  send it — possibly to another origin. `useLogin` now exposes `isRedirecting`,
  set **before** `applyAuthTokens` so there is no window at all. It is not
  `isPending`: that goes false the moment `onSuccess` returns, while
  `handleScoped` is still awaiting.
- **`LoginView` never waited for `hasHydrated`** — a second flash, on the same
  screen. `tokens` is null on the first render whether or not a session exists,
  so an already-signed-in visitor got a frame of the login form before being
  redirected. The auth store's own comment on `hasHydrated` names LoginView as a
  consumer that must wait, and it wasn't. Now gated in both the guard and the
  render.
- **The apex was keeping the session it had just given away.** The hand-off page
  rotates on arrival and the backend blacklists the old refresh token, so within
  a second the apex held a dead pair behind an access token that still looked
  valid for up to an hour — returning there later meant landing on the apex
  dashboard, working for a while, then dying at the first refresh as *"Your
  session expired."* It now hands the session on and drops its copy.
- **New `clearSession()` on the auth store, deliberately not `clearAuth()`.**
  `clearAuth` also wipes the offline query cache and a teacher's queued
  register/score drafts — correct when a session *ends* on a shared device,
  wrong when it is being handed to another origin, where it would be silent
  loss of unsubmitted work.
- **The apex now shows "Signing you in…", the same sentence `/auth-handoff`
  shows**, so the cross-origin move reads as one step rather than two loading
  screens. The URL bar still changes once — that is inherent to moving a
  session across origins, and the `/auth-handoff` stop is what reads the
  fragment.
- Clean `tsc`, `eslint`, `build`. **The ordering is verified by simulation, not
  in a browser** — there is no browser automation here, so the actual flicker
  needs one click-through on a deployed build to confirm.

**Student photo moved onto the avatar (2026-09-02, same day).** The upload
shipped inside **About → Edit**, between hobbies and ambitions — which is where
the field sits in `StudentProfileUpdateSerializer`'s whitelist, and exactly where
nobody looks for it. Reported as *"I can't see an upload image in the student
about card, no icon to indicate."* It was there and it was unfindable, which is
the same thing as not being there.
- **The control is now the avatar itself** (`EditStudentPhotoDialog`): a camera
  badge on the photo in the page header, opening a one-field dialog. You change
  a picture by clicking the picture.
- **The badge is always visible, not hover-only** — a hover affordance doesn't
  exist on a phone, and this page is opened on one constantly.
- **Gated on `canEdit`** (`useCanEditStudent`, mirroring `CanEditStudentProfile`).
  A reader who may not edit gets the plain avatar rather than a camera button
  that would 403 — the same rule as every other action on this page.
- **Removed from the About dialog** rather than left in both places: two
  controls writing one field is worse than a badly-placed one. `aboutSchema`
  lost `photo_key` and the dialog sends the three text fields it always did;
  the photo dialog sends its own single-field PATCH.
- **The lesson is about placement, not plumbing.** The API's field grouping is
  not an information architecture — `photo_key` shares a PATCH with favourite
  food, and that says nothing about where a person looks for it.

**Nothing clickable had a pointer cursor (2026-09-02).** Every button in the app
showed the arrow, not the hand. **Not a codebase mistake — the reset changed
underneath it:** Tailwind v3's Preflight set `cursor: pointer` on `button`, and
**v4's dropped that rule entirely** (verified in
`node_modules/tailwindcss/preflight.css` — there is no cursor declaration for
button at all), so every button fell back to the browser default.
- **One base rule in `globals.css`, not a `cursor-pointer` class per element.**
  A sweep across several hundred buttons is a bulk JSX rewrite — the thing this
  repo has been burned by twice — it can't reach Radix's own internals, and the
  next component added would silently miss it.
- **The native `<select>` was the biggest catch.** `components/ui/select` is a
  real `<select>` (deliberately, for the OS picker on phones), it's on 20+
  screens, and browsers give it `cursor: default`. It opens a dropdown on click,
  so it's in the rule.
- **Scoped to what actually takes a click.** Buttons, selects, summary,
  clickable input types (checkbox/radio/color/file/submit/button/reset), labels
  wrapping a checkbox or radio, and the ARIA roles Radix renders as divs
  (`menuitem`, `option`, `tab`, …). **Text-entry fields are deliberately
  excluded** — text, email, password, number, search and date keep the I-beam,
  because a pointer there promises a click where the gesture is typing.
  `a[href]` needs nothing; the UA stylesheet already points it.
- **Disabled is excluded two ways because Radix expresses it two ways** — a real
  `disabled` attribute on what it renders as `<button>`, `aria-disabled="true"`
  on what it renders as a div with a role. No `[data-disabled]` catch-all: it
  would be redundant *and* would lose on specificity to
  `button:not(:disabled)`, so it would have been a rule with a false comment.
- **Verified in the emitted CSS**, not just in source — the compiled selector
  list is present in the production chunk after Lightning CSS processing
  (which unquotes the attribute values but is otherwise identical).

**Pending invites paginated (2026-09-03).** The list asked for `page_size=100`
(the backend max) and threw the envelope's `count` away, keeping only `results`
— so the 101st invite was simply unreachable, with nothing on screen saying a
page had been cut off. The original comment called a school staying under 100
"expected in practice", which underrates how the list grows: **accepted and
expired invites never leave it**, so it accumulates for the life of the school
rather than tracking how many are outstanding.
- Now the standard shape used by Staff/Students/Parents/Admins: `page` in the
  filters, the full `PaginatedResponse` returned from the API layer, and the
  shared `PaginationControls` below the table. No `page_size` param — the
  backend's default is 25 (`CustomPagination.page_size`, confirmed alongside
  `REST_FRAMEWORK["PAGE_SIZE"]`) and the panel's constant matches it.
- **Every filter change resets to page 1.** Narrowing status/persona/search
  while on page 3 can leave fewer pages than that, and the request returns empty
  on a list that isn't — which reads as "no invites" rather than "no page 3".
- The four `invalidateQueries` callers (resend + the three invite forms) key off
  the `["invitations","pending"]` prefix, so they still refresh every cached
  page without change.
- Consistent with the other directories, there is **no `keepPreviousData`** — the
  table shows the loading line between pages. Worth revisiting for all six at
  once rather than diverging here.

**Legal pages written, and two marketing claims retracted (2026-09-03).** The
footer's three Legal links were all `href="#"`. Now `/privacy`, `/terms` and
`/data-protection`, in the `(marketing)` group so they inherit Navbar and
Footer. Content lives in `data/legal/*` behind a shared `LegalPage` shell —
numbered, anchor-linked sections, because a policy is read to find one clause.
- **Written from a field-by-field audit of the real data model**, not a
  template. Every category named in the Privacy Policy maps to an actual column
  in `accounts/models.py`, `audit/models.py` or the storage app.
- **The audit found two false claims, both live on the landing page.** The FAQ
  said *"You own your data and can export everything at any time"* and the
  feature grid said *"You own it and can export it anytime"* — **there is no
  export endpoint anywhere in the API.** `export_fees` is one of the seven
  permissions that gate nothing server-side. Both rewritten; the policy states
  the portability right is honoured *manually, on request*, and says so plainly
  rather than implying a button.
- **"Encrypted at rest" also went**, from the FAQ. Encryption in transit is
  real and verifiable; at-rest was never checked and is not ours to assert.
- **"NDPA compliance" / "NDPA-compliant" replaced throughout** — footer link,
  landing trust chip, feature grid, and the hidden `/settings/privacy` nav item
  (which additionally promised "exports" and "NDPA compliance settings" on its
  ComingSoon page). The rename is the substance: *compliance* asserts a legal
  status nobody has verified, and a trust chip is the worst place for one.
  *Data protection* describes a document we can stand behind.
- **The sensitive-data finding drove the whole shape of these pages.**
  `StudentProfile` stores blood group, genotype, allergies, chronic conditions,
  disabilities and emergency medications — health data, plus religion, **about
  children**. That is the highest-risk category a school system can hold, and
  the policies say so and advise schools to leave fields blank unless the school
  would act on them.
- **Gaps are stated, not hidden**: no self-service export, no automated erasure
  workflow, no online subscription payment, sub-processors partly outside
  Nigeria, and no advertised certification — with an invitation to ask us in
  writing instead.
- **⚠️ NOT externally researched.** The web-search budget was exhausted when
  this was written, so no NDPA text, NDPC guidance or 2025–26 amendment was
  checked against a source. Handled by **citing no section numbers, no
  registration tier and no certification** — only the Act and the Commission by
  name, plus the data-subject rights, which are stable. Anything more specific
  must be verified before it goes on the page. **These need a Nigerian lawyer's
  review before launch regardless**; they are an honest description of the
  system, not legal advice.

**Fee Collection KPI now picks the current term, not the newest one (2026-09-03).**
The dashboard's Fee Collection card (not the chart below it, which was already
correct — it plots every returned term) read `summary[summary.length - 1]`,
the last point by `start_date`. That silently breaks the moment a school sets
up next term's dates in advance, which is ordinary practice: the newest period
by date is a term nobody has started, billed at ₦0 and collected at ₦0, so the
KPI read the empty *next* term instead of the live one and fell through to "—"
on a school with perfectly healthy collection.
- **The backend already carries the fix — `get_collection_summary` returns
  `is_current` and `academic_period_id` per point**, added specifically so this
  KPI could select the school's active term rather than infer it from array
  order (see the docstring in `fees/services.py`). The frontend simply wasn't
  reading them; `FeeCollectionPoint` didn't even have the fields typed.
- `feeCollectionStat` now does `summary.find(p => p.is_current) ?? summary[summary.length - 1]`
  — falls back to newest only when no period is marked current at all, which is
  a school genuinely between terms rather than the "next term already
  scheduled" case this was written for.
- **Verified against fixtures**, not just read: seven cases including the
  motivating one (current term is the *middle* point, not the last), current
  billed-but-uncollected (must show 0%, not "—"), no term marked current, and a
  hypothetical older backend without the field (degrades to the old behaviour
  rather than crashing).
- Clean `tsc`, `eslint`, `build`. **Not verified live** — `school_os_web` has
  been down since the S3 pull (missing AWS env vars, see the backend-gaps
  section); worth a real click-through once it's up, specifically a school with
  a future term's dates already entered.

**Data Protection Policy given the same AKỤ TECHNOLOGY LTD pass (2026-09-03,
same day).** Section 1 previously said "SchoolOS is the data processor" and
section 10 said "SchoolOS is a Nigerian company" — both now name **AKỤ
TECHNOLOGY LTD** as the entity, matching the split Privacy and Terms already
draw (SchoolOS is the platform; AKỤ is the legal entity that operates it).
Contact restructured to the same email-as-list-item shape Terms uses, and the
same closing footer line added.
- **The re-paste of Privacy needed no changes** — verified paragraph by
  paragraph against the live file rather than assumed identical, and the only
  two differences were spots already fixed in the previous em-dash pass. Worth
  knowing: the user's own source draft still carries em dashes in places
  already cleaned here, so a future re-paste of any of these three should be
  diffed against the live file rather than applied wholesale.
- Verified in the compiled output: 0 em dashes across all three pages, AKỤ
  named and bolded at both points, footer present.

**Terms of Service revised twice more the same day.** First pass added the
registered company (AKỤ TECHNOLOGY LTD, both addresses), replaced the
₦1,000/90-day trial commercial terms with a free pilot of unspecified length
and no committed pricing, and a data-export promise on leaving that names a
format (spreadsheets/CSV) and a timeframe — going further than the Privacy
Policy's plainer "we return or delete on request." **Flagged rather than
silently fixed:** this directly contradicts `data/pricing.ts` and the FAQ,
which still state a firm ₦1,000/student/term and a fixed 90-day trial on the
public pricing page — a school reading both would see the homepage promise a
number the Terms explicitly disclaim as "a plan, not a commitment." Not
touched pending a decision on the pricing page itself.
- Second pass, minutes later: section 5 now names **both** the Privacy Policy
  and the Data Protection Policy as incorporated (was Privacy Policy alone),
  and the WhatsApp/phone contact block added in the first pass was removed
  from section 12, leaving email only. Both confirmed in the compiled output.
- Section ids were freed to match the new headings (`pilot-and-cost` instead of
  the old `trial`) — checked first that nothing links to a specific `/terms#`
  anchor, so nothing else needed updating.
- Same `**bold**` → `LegalRichText` pattern as Privacy; verified in the
  compiled HTML rather than assumed from source.

**Privacy Policy updated with the legal entity, and a bold-text renderer added
to the legal shell (2026-09-03, same day).** The user supplied revised copy
naming **AKỤ TECHNOLOGY LTD** as the company behind SchoolOS, an explicit
controller/processor split (school = controller, AKỤ = processor for school
records; AKỤ = controller for its own business records), a 72-hour
breach-notification commitment, a parental-consent-form-template offer in the
Children section, and a closing "operator of SchoolOS" line — none of which
existed in the previous draft.
- **The copy leans on bold for legal emphasis** ("the school is the **data
  controller**", the company name, the contact email), so `LegalRichText`
  (`components/legal/legal-rich-text.tsx`) was added: parses exactly `**bold**`
  and nothing else — no markdown library, since links/headings/lists already
  have their own typed fields on `LegalSection` and would be unused syntax to
  support. Wired into every body paragraph, list item and callout in
  `LegalPage`, so Terms and Data Protection get the capability too even though
  today only Privacy uses it.
- **First pass used a module-level `/g` regex with manual `.lastIndex` resets**,
  which `react-hooks/immutability` correctly rejected — a shared regex object
  mutated during render is exactly the kind of external state that breaks under
  concurrent rendering. Rewritten on `String.matchAll`, which owns its iterator
  per call with nothing shared to step on.
- **New optional `footer` field on `LegalDocument`**, rendered small and
  separated below the last section — for the closing entity line. Left
  optional and unset on Terms/Data Protection rather than added there
  unrequested; they already name the operator within their own sections.
- **Caught a slip against the standing house rule**: the first draft of the new
  footer line itself used an em dash ("AKỤ TECHNOLOGY LTD — operator of
  SchoolOS"), copied straight from the user's pasted markdown, contradicting
  the no-em-dash pass from earlier the same day. Fixed to a comma before it
  shipped.
- **Verified against the compiled output**: 0 em dashes, `<strong>` present at
  every intended emphasis point (company name, "Identity:" and the other list
  labels, "data controller"), zero unrendered `**` in visible DOM (raw `**`
  only appears inside the RSC hydration payload, which is expected — that's
  serialized prop data, not rendered text). Clean `tsc`, `eslint`, `build`.

**School creation now hands off to the subdomain, same as login (2026-09-03).**
`useCreateSchool`'s `onSuccess` always did `router.push(path)` — same-origin —
so a school created on the apex stayed on `myschoolos.io/onboarding` while its
real home was `<slug>.myschoolos.io`. Now mirrors `useLogin`'s `handleScoped`
exactly: `if (slug && getCurrentSchoolSlug() === null)`, build the fragment URL
via the same `buildHandoffUrl`, `clearSession()` before leaving so the apex
doesn't keep a soon-to-be-blacklisted refresh token behind a still-valid-
looking access token, then `window.location.href`.
- **`CreateSchoolResponse` was missing a field the backend always sends.**
  `accounts/views.py`'s `create_school` action unconditionally serializes the
  new school through `SchoolDetailSerializer(school, include_billing=True)`
  and attaches it as `data['school']` — same serializer login's own
  `getSchoolDetail()` reads — but the frontend type only had
  `requires_school_selection`/`state`/`access`/`refresh`. Added `school?:
  SchoolDetailResponse`.
- **The hook now hydrates the store from that response, not from the submitted
  form.** The old code re-derived `school_type` from `levels` client-side
  (duplicating backend logic already run once to build the request, then run
  again server-side, then thrown away) and used `variables.slug` — the typed
  value — instead of the created record. `school_type`/`levels`/`slug` now
  come straight from `data.school`, the canonical result. `setCurrentSchool`
  stays the right call (not `hydrateSchool`): its whole contract is resetting
  session/classes/subjectCount for a genuinely new school, which this always is.
- **No login-style flicker risk here, and that's a property of the target page,
  not something ported over.** `LoginView`'s bug was a *second* component
  (its own already-signed-in guard) reacting to tokens landing before the
  redirect resolved. `/create-school` has no such guard — nothing else on that
  page watches `tokens`. So no `isRedirecting` flag was needed; the async gap
  in `onSuccess` exists here too (`isPending` still goes false before the
  hand-off's own work finishes, pre-existing and unchanged), but with nothing
  reacting to it, it doesn't produce an observable bug the way it did on login.
- **Traced rather than assumed**: `resolvePostAuthPath({ state: data.state })`
  is byte-identical to the pre-existing call, so the resolved `path` (typically
  `/onboarding` for a fresh school) is unchanged — only what happens *with*
  that path (hand off vs. local push) is new. Confirmed `createSchool`/
  `useCreateSchool` have exactly one call site (`create-school-form.tsx`), so
  no other flow needed updating.
- Clean `tsc`, `eslint`, `build`. **Not verified live** — same blocker as
  everything else this session, `school_os_web` is still down on the missing
  AWS env vars.

**Class arm naming fixed at the root, not screen by screen (2026-09-03).**
Reported as two things: pickers like Teaching Assignments' class-arm dropdown
showing bare "A", "B" with no class name, and "Default" showing through
somewhere with no real arm entered. Both traced to `armDisplayName`
(`lib/school/arm-display-name.ts`), the one helper ~17 files already funnel
arm-naming through — so the fix landed there once, rather than at each
call site.
- **The backend never named an arm "Primary 1A".** `ClassArm.name` is just
  "A" — confirmed in `academic/models.py`. The frontend's whole naming layer
  exists to combine it with the class, and `armDisplayName` was the one place
  that DIDN'T: it returned the bare arm name for a real arm, full stop. Now
  `"{class} {arm}"` — "Primary 1 A" — matching what `arm-multi-select.tsx`
  (the teacher/parent invite arm picker) already did correctly and in
  isolation, and what three separate comments elsewhere in the codebase
  described as the intended behaviour without the code actually doing it
  (`use-my-classes.ts`, `teacher-subject-assignments.tsx`, and dead code in
  `use-my-assignments.ts` all said "JSS 1 A" in a comment while the function
  beside it returned "A").
- **The "Default" leak was a real, separate bug, not just a missing check.**
  The placeholder arm's actual name (`AcademicService.create_classes`) is
  `f"{class_obj.name} - Default"` — e.g. "Primary 1 - Default" — not bare
  "Default". `armDisplayName`'s existing string-fallback (for the one embedded
  shape with no `is_default` flag, `ClassArmSubjectResultSubmissionSerializer`)
  compared against bare `"Default"`, which can never match "Primary 1 -
  Default". So the fallback never actually fired — every class with no real
  arms showed the raw string verbatim on the Result Review queue and the
  Submission Scores dialog, the two screens that rely on it. Fixed by building
  the comparison from the real `className` argument instead of a fixed
  literal.
- **`buildArmOptions`** (`lib/school/arm-options.ts`) — the actual choke point
  behind Teaching Assignments, Attendance, Promotion, Broadsheet, Leaderboard,
  Publish Results, Review Queue, Principal's Remarks, and both student-add
  flows (13 screens total, per the file's own comment) — built its own inline
  `label: arm.name`, bypassing the helper entirely. Now calls
  `armDisplayName(arm, klass.name)`, so every one of those pickers gets the
  fix without being touched individually.
- **Two screens had already worked around the bare-name bug by showing the
  class name a second time underneath, and now show it twice for real.**
  `my-classes-page.tsx` ("My Classes" teacher tiles) had `{klass.label !==
  klass.className && <p>{klass.className}</p>}` — a small grey class name
  under a big bare arm letter. `class-arm-detail-page.tsx` had `{arm.class_name}
  · {levelLabel}` under a bare-arm-name heading. Both fixed to stop repeating
  what the (now full) label already says — the class-arm-detail page keeps
  only the level line, the teacher tile drops the second line entirely.
- **`use-leaderboard.ts`'s `armLabel` bypassed the helper too**, reading
  `current_class.arm_name` raw with no `is_default` check — same "Primary 1 -
  Default" leak, on the leaderboard's inline "· A" tag. Fixed to suppress the
  tag entirely (not prefix it) when the class has no real arm: a leaderboard
  ranking one class across several arms only needs the bare letter to
  disambiguate rows FROM EACH OTHER (the class itself is the page's own
  heading, so `leaderboard-table.tsx` was deliberately left showing the bare
  arm — the one place in this pass where bare is correct, because the class
  name is already on screen exactly once, not zero times).
- **`platform-person-row.tsx`** (the platform admin's de-identified student
  directory — admission number + class is the *only* identifying context on
  that row, per the screen's own design) and **`note-row.tsx`** (a teacher
  note's "written when in ⟨class⟩" tag) both read `arm_name` raw with no
  `is_default` guard. Both switched to `armDisplayName`.
- **Deleted dead code carrying the wrong assumption in a comment**:
  `groupByClassArm`/`MyClass` in `use-my-assignments.ts` had zero consumers
  (confirmed — only the query hook beside it is imported anywhere) and its
  comment claimed `arm_name` "is the full label," which is false; a future
  reader copying that pattern would have reproduced the exact bug this fixes.
- **Verified against fixtures**, not just read: 9 cases covering the real
  backend placeholder string with and without the flag, null/undefined names,
  a school that names an arm literally "Default," and the defensive
  already-prefixed guard. Clean `tsc`, `eslint`, `build`.
- **Deliberately left bare, and why**: `arm-row-review.tsx` (Settings ›
  Classes, where an admin renames/deletes an arm listed directly under its own
  class heading — bare is correct, the heading IS the class) and
  `leaderboard-table.tsx` (above). Neither was a bug.
- **Not verified live** — same blocker as everything else this session,
  `school_os_web` is still down on the missing AWS env vars. First thing worth
  clicking once it's up: Teaching Assignments' arm dropdown, the Review Queue
  for a class with no real arms, and a teacher's My Classes tile.

**Footer and navbar cleaned of dead links (2026-09-03).** "What's new" and
"Blog" pointed at `href="#"` with no page behind either — removed outright
rather than left as a link that scrolls the reader back to the top and reads
as broken. "Contact" had the same problem (no contact page exists) and now
goes straight to `mailto:hello@myschoolos.io` instead.
- **"About" was a mislabel, not just a rename.** The section both the navbar
  and footer called "About" (`BuiltForNigeria.tsx`) has never been
  company-about copy — its content is the three-term calendar, NERDC subjects,
  grading, Naira payments, offline-first: how the product fits a school's own
  workflow. Relabelled "How It Works" everywhere, and the section's `id`
  renamed from `about` to `how-it-works` to match — a nav item reading "How It
  Works" that linked to a fragment literally called `#about` would be exactly
  the kind of thing someone notices in the address bar. `MobileNav.tsx` reads
  `NAV_LINKS` directly, so it inherited the rename with no separate edit.
- **Product and Company footer groups now hold only what's real** — two links
  each (Features/Pricing; How It Works/Contact) rather than padding out to
  three with a dead one. No filler added.
- Clean `tsc`, `eslint`, `build`, and verified against the **compiled** landing
  page and `/book-demo` (root-relative, so the anchor works from both): "How It
  Works" present, `#about` gone, `href="#"` count zero anywhere in the page,
  no "Blog"/"What's new" text, mailto present.

**Teacher notes narrowed to form teachers, and collapsed to one running note
per student (2026-09-03).** Was: any teacher could see and write notes on any
student (the backend's own deliberate design — `StudentNoteService`'s
docstring says so explicitly), rendered as a chronology of separately-composed
entries behind an "Add note" click each time.
- **Visibility now gated on being the CURRENT form teacher of the student's
  class** — `useNotePermissions(currentClassArmId)` checks
  `me.teacher.class_arms` (arms this teacher leads) against
  `student.current_class.class_arm_id`, not against the note's own historical
  class (which can differ after a transfer). This is a **frontend-only**
  narrowing — the backend still permits any teacher to read/write, since that
  policy lives in `StudentNoteService` and this workspace can't change it — so
  the section simply doesn't render for a non-form-teacher rather than the API
  refusing them; a direct API call would still work for them today.
- **Admins keep view access, and that was a judgment call, not a spec.** The
  ask said "only teachers that are form teachers"; nothing was said about
  admins either way. Kept visible because admins already see everything else
  on this page, already hold delete rights over any note
  (`edit_students`), and are the only backstop if something needs review after
  the writing teacher has rotated out. **Flagged, not assumed silently** — easy
  to flip to admin-excluded if that's not what was meant.
- **Verified with 9 fixture cases**, not just read: admin with/without a
  current class, the exact-match form teacher, a form teacher of a *different*
  arm (must be denied — this is the case that actually enforces "form teacher
  of THIS class", not "a form teacher somewhere"), a subject-only teacher,
  and a student with no current enrolment.
- **One box, not a list of separately-triggered composers.** The "Add note"
  button that revealed a composer is gone; a form teacher now sees the
  textarea always present at the top of the same bordered card, and submitting
  appends to the list below it in place — no modal, no toggle state. Past
  entries still carry author/date (the backend has no other way to record who
  said what when, and that provenance is real value two years later — losing
  it to make the box look more "singular" would cost more than it gained), but
  render as lines in one log rather than individually-triggered messages.
- **1000-character cap**, matching `optionalLongText` in
  `student-edit-schema.ts` (the same limit already used for allergies, hobbies,
  chronic conditions) — picked for consistency with the rest of this student
  record rather than a new number invented for this one field. Enforced via
  the textarea's own `maxLength` (a hard stop, not just validation) plus a
  live `n/1000` counter that turns clay-coloured past the limit.
- Clean `tsc`, `eslint`, `build`. `NoteRow` now takes `permissions` as a prop
  computed once by the parent, rather than calling the hook again per row.
- **Not verified live** — same blocker as everything this session,
  `school_os_web` still down on the missing AWS env vars. Worth a real
  click-through once it's up: a subject teacher should see nothing, the
  current form teacher should see one box, and a teacher who *used to* lead
  that arm should also see nothing once they've rotated out — even though
  their own past entries are still in it.

**"How It Works" didn't scroll when clicked from the landing page itself
(2026-09-03).** The id/href rename from the previous entry was correct and
already verified in a production build — the actual bug was one level down,
in how Next handles a `<Link href="/#section">` click when the visitor is
**already on `/`**. Checked against this Next version's own docs rather than
assumed (`node_modules/next/dist/docs/.../link.md`, "Scrolling to an id"): the
built-in scroll-to-hash behaviour is described as firing **on navigation** —
and a same-route, hash-only click isn't a navigation Next treats that way, so
the URL updated and the page never moved. Cross-route hash links (e.g.
`/book-demo` → `/#pricing`) were never affected, which is why the four anchors
looked fine when that fix landed on 2026-08-30 — nobody had tested a click
from the landing page to its own section before.
- **Fixed with `useInPageAnchorClick`** (`lib/scroll-to-in-page-hash.ts`): on
  click, compares the link's path against the current pathname; only when
  they match (i.e. only the case Next doesn't handle) does it
  `preventDefault`, `scrollIntoView` the target element directly, and
  `history.pushState` to keep the address bar honest. A real cross-page link
  falls through untouched — Next's own behaviour there was never broken.
  `scrollIntoView` honours each section's existing `scroll-mt-24`, so the
  fixed Navbar offset didn't need a second number to keep in sync.
- **Wired into all three places a marketing anchor is clickable**: `Navbar`,
  `MobileNav` (composed with its existing `onClose`, so the drawer still
  closes even when the tap also scrolls the page under it), and `Footer`.
  Not just the one link reported — the underlying mechanism was identical for
  Features/Pricing/Product too, on every same-page click, so scoping the fix
  to only "How It Works" would have left the same bug live under the other
  three.
- **`Footer` is now a client component**, which it wasn't before — the only
  change needed to attach the click handler, matching the stated exception in
  this repo's own "server components by default" rule.

**Footer's Product/Company groups audited and reshaped, same request.** Asked
directly: is the structure right, change what isn't.
- **"Company" is gone as a heading.** It held "How It Works" (product
  narrative, not company narrative — see the id-rename entry above) and
  "Contact", which just duplicated the brand column's own
  "Lagos, Nigeria · hello@myschoolos.io" as a link instead of plain text. There
  is no About-the-company page, no blog, no careers page behind either
  candidate for a real "Company" column, so rather than leave a column with one
  thin, redundant link, it's gone: **How It Works moved into Product**
  (matching where the navbar already puts it, right after Pricing), and the
  brand column's email became a real `mailto:` link so there's exactly one
  clickable contact line, not two representations of the same address.
- **Grid rebalanced** from four columns (brand + 3 groups) to three (brand +
  Product + Legal) — `md:grid-cols-[2fr_1fr_1fr]`, so Legal doesn't stretch
  into a phantom fourth slot.
- Clean `tsc`, `eslint`, `build`; verified in the compiled output on both `/`
  and `/book-demo` — "Company" and the standalone "Contact" link gone from
  both, "How It Works" present under Product on both, the brand-column email
  is a `mailto:` link.
- **Not verified in a real browser** — there is no browser automation here, so
  the actual scroll-and-land behaviour (as opposed to the click being wired
  correctly in the compiled JS) still wants one real click-through once the
  dev server's up.

**Result Review paginated (2026-09-03).** Same family of bug as the pending
invites fix: `useReviewQueue` asked for `page_size=100` (the backend max), kept
only the first page, and showed "Showing X of Y — exceeds the 100-per-request
limit, so the queue is incomplete" for any term past that ceiling — with no
way to reach the rest.
- **Not a straightforward server-paginated fix, and here's why.** The queue's
  own sort is deliberate and load-bearing: "submitted, awaiting review" items
  surface first, everything else after (`STATUS_ORDER`, a comment that exists
  specifically so nobody "fixes" it to alphabetical). `ClassArmSubjectResultSubmissionViewSet`
  has no `ordering` param — confirmed against the viewset — so paging through
  the server's own order would scatter "needs your review" items across pages
  instead of surfacing them, undermining the one thing this screen is for.
- **So `useReviewQueue` now loops every backend page** (100 at a time, via
  `next`) and returns the complete term, and pagination happens client-side
  over the correctly-sorted, correctly-filtered result. This is safe precisely
  because a `ClassArmSubjectResultSubmission` row is created lazily — only once
  a teacher has entered a score for that (class_arm, subject, period), per the
  model's own docstring — so the true total is bounded by real submitted work
  for one term, never pupil-scale. A handful of requests even for a large
  school deep into a term.
- **Class/subject filters moved conceptually from "narrow the fetched batch"
  to "narrow the complete term"** — no code change to the filters themselves,
  but they now correctly can't miss a submission that simply didn't make the
  old 100-row cutoff. `filterset_fields` on the viewset already supported
  `class_arm`/`subject`/`academic_period`, confirmed before relying on it.
- **The "N awaiting your review" count and the subjects filter's option list
  are both computed over the full term, not the visible page** — paging to
  page 2 must not make the count look like work vanished, and the subject
  dropdown must not change contents as someone pages through.
- **Verified with 16 fixture cases**: the fetch loop at 0/1/100/101/250/300
  rows (100 and 101 are the exact old ceiling and one past it), no duplicate
  or dropped rows across the loop, status-first ordering holding across a set
  bigger than one UI page, a class filter matching correctly against the full
  300-row set rather than a truncated one, and a correct partial last page.
- **Extracted `useReviewQueueView`** (`hooks/use-review-queue-view.ts`) — the
  filter/sort/paginate derivation, no JSX — to bring `review-queue-page.tsx`
  back under 150 lines after adding the pagination state; a real seam (pure
  derivation vs. layout), not line-count theater.
- Two other consumers of the old `{submissions, total}` shape
  (`publish-results-page.tsx`, `use-results-progress.ts`) needed updating to
  the new flat-array return — caught by `tsc`, not missed.
- Clean `tsc`, `eslint`, `build`. **Not verified live** — same blocker as
  everything this session, `school_os_web` still down on the missing AWS env
  vars.

**Three unrelated bugs reported together, fixed separately (2026-09-03).**

**1. Offline scores (and attendance marks) could vanish on refresh while still
offline — the highest-stakes of the three, given this is the exact code
CLAUDE.md flags as fragile with no test safety net.** Reported for scores;
tracing it found the identical bug in attendance's register draft, since
`use-register-draft.ts` is explicitly modelled on the same shape.
- **Root cause, precisely**: `changed` (in both `use-score-draft.ts` and
  `use-register-draft.ts`) treats a draft entry as "no longer unsaved" the
  moment it matches what was just handed to the mutation queue —
  `usePendingScores`/`usePendingMarks` read the QUEUED value, not a
  server-confirmed one. That's the *correct* behaviour for the "N unsaved"
  badge (a teacher shouldn't be nagged about something already queued). But
  `isSynced` — the signal that clears the raw draft from localStorage — reused
  the SAME `changed` value. A comment on this code claimed "while a save is
  still queued offline the server copy hasn't moved, `changed` stays
  non-empty, and the draft is kept" — traced it and that claim was wrong: the
  `queued`/`inFlight` branch short-circuits BEFORE the server comparison ever
  runs, so `changed` goes empty the moment the draft matches the QUEUE, not
  the server.
- **The actual sequence**: type a score offline → Save queues a paused
  mutation → draft now equals the queued value → `changed` empties →
  `isSynced` fires → `clearScoreDraft` wipes the ONLY surviving local record of
  what was typed, while the mutation is still unconfirmed → refresh while
  still offline re-seeds from `readScoreDraft` (now empty) plus `scores` (the
  server hasn't received anything yet) → the score is gone. Once online, the
  queued mutation finally completes, `onSuccess` invalidates `["results"]`
  (`use-enter-scores.ts`) or `["attendance"]` (`use-bulk-mark.ts`), and the
  score reappears — from the server, exactly as reported.
- **Fixed by introducing a separate, stricter `unconfirmedByServer`** — the
  same filter as `changed`, minus the `queued` short-circuit — used only for
  the clear-draft decision. `changed` itself is untouched, so the "unsaved"
  badge and what gets resent on a second Save both keep their existing,
  correct behaviour. This is a one-line change in what `isSynced` compares
  against, not a change to the render-time seeding order in
  `use-score-draft-sync.ts`/`use-register-draft-sync.ts` — the part explicitly
  called out as load-bearing and risky to touch; neither file was modified.
- **Verified both directions weren't broken**: confirmed both mutations'
  `onSuccess` genuinely invalidate the underlying query (so the fix doesn't
  leave the draft stuck forever once really saved), and reproduced the exact
  reported sequence in a fixture — the OLD logic loses the score after an
  offline refresh, the NEW logic keeps it and still clears correctly once the
  server actually confirms it.

**2. Parent-facing "Your mother" next to the child's admission number.** Not
wrong data — `child.relationship` is the parent's own recorded relationship to
that child — but wrong phrasing: read on the CHILD's own results screen, "Your
mother" reads as naming a third person (the reader's own mother), not stating
who the reader is to this child. Changed `ChildContextBar` (used on the
parent's home, results, fees and attendance screens) from inline "· Your
{relationship}" text to a plain role badge — "Mother" / "Father" / "Guardian" —
matching how the same field already renders on the admin-facing linked-parents
list (`student-parent-links.tsx`), which states the fact without the
possessive ambiguity.

**3. Payments → Fees breakdown intermittently missing until a second click.**
Two real gaps in `use-student-fees-selection.ts`, both about how robustly the
`?student=&period=` deep link gets applied:
- **Asymmetric robustness between the two halves of the same deep link.** The
  student half already re-applies whenever the incoming id differs from what
  was last consumed. The term half only ever applied `initialPeriodId` once,
  in a mount-only effect with `exhaustive-deps` explicitly disabled — correct
  only if this component instance is guaranteed fresh per distinct link, which
  Next's client-side route cache doesn't strictly promise (back/forward
  navigation is documented to reuse cached segments to preserve scroll
  position). Fixed to follow the identical re-apply-on-change rule the student
  half already used, removing the fragile mount-only effect and its lint
  suppression.
- **The main content area ignored `isResolvingStudent` entirely** — during the
  window after a deep-linked id arrives but before `useStudentDetail` resolves
  it, the context bar correctly showed "Loading student…" while the panel
  below it showed "Search for a student to see their fees," which reads as the
  link having silently failed rather than still being in flight. Added the
  missing branch.
- Honest caveat: I could not reproduce the exact intermittency in a browser —
  there is none available in this session — so this is the most well-justified
  fix from static reading, not a confirmed root cause the way the offline bug
  above is. Worth a real click-through once the backend is up.

Clean `tsc`, `eslint`, `build` across all three. **Not verified live** — same
blocker as everything this session, `school_os_web` still down on the missing
AWS env vars.

**Three offline-UX bugs reported together, addressed with a mix of a
root-cause fix and safety nets (2026-09-04).**

**1. Attendance silently reverting to a previously-loaded date when the picker
is used offline** — root cause identified with high confidence and fixed.
`attendance/page.tsx` is an async Server Component that bakes `?arm=&date=`
from `searchParams` into `initialArmId`/`initialDate` props — the same shape
as `/fees`. `public/sw.js`'s `networkFirst` handler falls back to
`cache.match(request, { ignoreSearch: true })` on a failed fetch, with a
comment claiming this was safe because "the server returns the same document
for /attendance whatever ?arm= says" — **false** against the current page,
which is genuinely searchParams-dependent. Offline, picking a date never
opened on this device triggers `attendance-page.tsx`'s URL-sync effect to
`router.replace()` to that exact URL; the RSC fetch for it fails (nothing
cached under that query), the service worker's `ignoreSearch` fallback matches
*some other* cached `/attendance?...` entry instead, and its stale baked-in
props overwrite the picker's own state — reading as a silent revert. Fixed by
moving the `unavailableOffline` computation (`(savedPaused && !savedRecords)
|| (rosterPaused && !roster)`, already used lower in the same component) ahead
of the URL-sync effect and gating the `replace()` call on it: `attendance-page.tsx`
now leaves the URL alone for a selection nothing local can satisfy, so the
component's own existing "No saved copy of this date" message renders instead
of being clobbered by a doomed navigation. Required reordering the `useRoster`/
`useAttendance` hook calls and the `unavailableOffline`/`todayUnmarkedOffline`
derivations above the effect — a pure reorder, no hook became conditional, and
`unavailableOffline` is now computed before the component's one early return so
the effect's closure can never read it uninitialized. **`public/sw.js` was
deliberately left untouched** — CLAUDE.md/PROJECT.md flag this exact class of
offline-critical code as fragile with no test safety net, and there is no
browser in this session to verify a service-worker change actually works
without risking currently-working offline scenarios (today's register,
already-visited dates). The `ignoreSearch` comment's now-stale reasoning should
get corrected whenever someone touches that file with a browser in hand.

**2. Attendance showing the placeholder root error boundary ("Something went
wrong.") instead of an explanation, opened offline on a device that's never
loaded it** — confirmed: `app/error.tsx` is a literal, un-implemented
placeholder (`// Placeholder error boundary. TODO (Phase 2): design and
implement.`), and it's root-scoped, so any uncaught exception anywhere also
takes out the sidebar. Added a shared `components/shared/route-error.tsx`
that reads `navigator.onLine` directly (a one-shot snapshot at crash time, not
the app's reactive `useOnlineStatus`/`onlineManager` — an error boundary's
render only happens once per crash) and shows an honest "You're offline, and
this hasn't finished loading on this device before" message when offline, or a
generic retry button otherwise. Wired it into two new **route-segment**
boundaries, `attendance/error.tsx` and `results/error.tsx` — segment-scoped,
not root, so the dashboard shell survives instead of the whole page being
replaced.

**3. Score entry blank offline, only recovering on a manual refresh, even
after having loaded the page before** — lower confidence than the other two.
Read `score-entry-page.tsx`, `use-score-sheets.ts`, `route-access-guard.tsx`,
and `sync-status-strip.tsx` in full looking for an unguarded render path and
found none — every offline gate in this screen is already correctly ordered
ahead of `isPending`/`isError`, matching this codebase's established
convention. `results/page.tsx` itself is a plain synchronous component with no
`searchParams`, ruling out the exact `/fees`/`/attendance` mechanism as a
direct cause here. The best remaining hypothesis, unverified: a soft
client-side navigation onto `/results` requests the RSC-payload format, which
may not `Vary`-match what the service worker precached at `install` time via a
plain HTML `fetch()` — if that fetch fails and falls outside the
`fallbackToOfflinePage` path (only true for `request.mode === "navigate"`,
which a soft RSC fetch is not), it throws with nothing rendered. Given the
uncertainty, no change was made chasing this specific mechanism; `results/error.tsx`
(above) is the safety net — if it recurs, the screen now explains itself
instead of going blank. Worth a real click-through (load Score Entry once
online, go offline, navigate away and back via a `<Link>` rather than a
refresh) once the backend is up, to confirm or rule out the hypothesis
properly.

Clean `tsc`, `eslint`, `build` across all four touched/new files
(`attendance-page.tsx`, `route-error.tsx`, `attendance/error.tsx`,
`results/error.tsx`). **Not verified live** — same blocker as everything this
session, `school_os_web` still down on the missing AWS env vars; bug 1's
mechanism is well-supported by reading the service worker and page source
side by side, bug 3's is an explicitly flagged guess.

**Payments → Fees breakdown not auto-showing on the first click, root cause
found (2026-09-04).** Reported once already (2026-09-03) and "fixed" by
correcting the term-half of the deep link and adding an `isResolvingStudent`
branch — both genuine improvements, but neither was the actual cause, which is
why the user saw no change. `school_os_web` came up mid-session (AWS env vars
were added on the user's side), which didn't change the diagnosis — this bug
is purely client-side — but did confirm the container itself now boots clean.
- **Root cause**: `use-student-fees-selection.ts`'s URL-sync effect (added
  2026-09-03 alongside `attendance-page.tsx`'s own arm/date sync, described in
  its own comment as mirroring it) fires on every render and unconditionally
  writes `student`/`term.periodId` back into the URL. On the render right
  after landing on `?student=X&period=Y`, `student` is still `null` — the deep
  link hasn't resolved yet, `useStudentDetail` is mid-flight — so this effect
  ran anyway and rewrote the URL to `?period=Y`, **stripping `student=X` while
  the fetch for X was still in flight**. That URL change flows back down as a
  new `initialStudentId` prop (now `undefined`), which flips
  `useStudentDetail`'s `enabled` to `false` and changes its query key (both
  keyed off `initialStudentId`) — orphaning the original request from this
  hook's point of view. The fetch itself isn't cancelled and still lands in
  the TanStack cache, just under a key nothing is watching anymore, so the
  screen falls through to "Search for a student" and stays there.
- **Why it looked intermittent, and why a second click "fixed" it**: this is a
  straight race between that effect firing (scheduled right after the first
  paint) and `useStudentDetail`'s fetch resolving. Slow enough — cold
  connection, cold Django worker — and the effect wins, stripping the link
  before resolution. Fast enough — or the SAME student's detail already sitting
  warm in cache from the prior orphaned fetch — and the render-time seeding
  block (`if (deepLinkedStudent.data && ...)`) sets `student` synchronously
  before the effect ever runs with a null value, so the URL is written
  correctly. A retry of the same student is far more likely to win because
  the first, silently-orphaned fetch already warmed that exact cache entry.
- **Fixed** by computing `isResolvingStudent` ahead of the effect (previously
  only returned from the hook, computed after) and skipping the URL write
  entirely while it's true — the same shape as the offline guard just added to
  `attendance-page.tsx` above, applied here for a race instead of an offline
  gap. Once resolution settles, success or failure, the effect resumes
  normally.
- Clean `tsc`, `eslint`, `build`. **Still not verified live** — the backend
  coming up mid-session didn't help here since there's no browser in this
  session to actually watch the effect-timing race play out; this is a
  logic fix derived from tracing the exact render sequence, not something
  reproduced and confirmed fixed by observation. Worth a deliberate
  slow-network click-through (DevTools throttling) to confirm.

**Two related questions from the same message, not bugs — answered rather
than changed:**
- **"Why does pagination fetch everything up front, then not re-fetch on
  Next?"** — asked after using the Result Review queue (2026-09-03, above).
  That's deliberate, not an oversight: the queue's priority sort
  (submitted-and-awaiting first) has no backend equivalent — there's no
  ordering param on that endpoint — so paging through the server's own order
  would scatter the items that most need attention across pages. Fetching the
  full term's submissions once (bounded by real submitted work, not pupil
  count) and paginating client-side over the correctly-sorted result is what
  keeps that sort intact. The real fix, if this is worth revisiting, is a
  backend ordering param — a `SchoolOS-backend` change outside this workspace.
- **"Payment table headers not aligned — Billed/Paid/Owing sit at the end,
  Student/Admission no. sit at the start."** — checked `arrears-table.tsx`:
  this is intentional, not a misalignment bug. Every numeric column
  (`Billed`/`Paid`/`Owing`) is `text-right` in both its `<th>` and its `<td>`s,
  consistently, matching how `payment-log-tab.tsx`'s `Amount` column also
  right-aligns — a standard convention so digits line up for scanning, name
  columns stay left-aligned since there's nothing to line up numerically.
  Flagged back to the user rather than changed, since "intentional" and "what
  the user wants" aren't the same thing here.

**Confirmed: offline "glitching" (Attendance/Score Entry/Dashboard all showing
errors, unpredictably) traces to testing against `npm run dev`, not an app bug
(2026-09-04).** `ServiceWorkerProvider.tsx` deliberately unregisters the
service worker and deletes every offline cache on every page load outside
production — its own comment already says so ("offline behaviour can only be
exercised meaningfully against a production build... `npm run build && npm
start`"), done on purpose because Turbopack's non-hashed dev chunks would
otherwise get pinned by a live worker and break the app in a worse way. With
no service worker, there is no offline fallback for the page shell at all, so
a fresh offline visit can fail before any of this session's in-app offline
logic (the "No saved copy" message, the new `RouteError` boundaries) ever gets
a chance to run — and whether an old registration is still half-torn-down when
you go offline is timing-dependent, which is why it looked intermittent.
Checked the shell components most likely to be an alternative explanation
(`DashboardShell`, `AppTopbar`, `AppSidebar`, `TermChip`, `SchoolSwitcher`,
`UserMenu`, `RouteAccessGuard`, `AuthGuard`, `useSyncSchoolData`,
`useAccessStatus`) — all correctly guard their pending/paused states, nothing
else found. **Not independently confirmed** — no browser in this session to
verify the glitching actually stops under `npm run build && npm start`;
asked the user to try it.

**Fee item filter added to the Payment log (2026-09-04).** `PaymentViewSet`
already supports `?fee_item=` (`fees/views.py:160`, alongside `student` and
`status`, the latter already wired up) — this just wires up the missing third
one. Needed a school-wide (not per-class) fee-item list to populate the
dropdown, which the existing `getFeeItems`/`useFeeItems` couldn't give (both
require a `klassId`) — added `getFeeItemsForPeriod`/`useFeeItemsForPeriod`,
which omit `klass` entirely rather than sending it empty (`FeeItemViewSet`'s
`filterset_fields` treats each independently, so this is a supported query,
not a workaround). Scoped to the school's current term specifically (own
internal `useTermSelection()`, no picker shown) rather than every fee item the
school has ever created, since payments themselves have no period filter on
the backend at all — an unscoped fetch would grow every term forever, and the
overwhelming majority of filtering happens against what's current anyway.
Options are labelled `name — class_name` since a term's "Tuition" is a
separate `FeeItem` row per class sharing that name. Clean `tsc`, `eslint`,
`build`.

**Pagination audit across the whole app, as asked (2026-09-04).** Confirmed
DRF's global default (`CustomPagination`, 25/page, 100 max) applies to every
list endpoint in `SchoolOS-backend` — grepped for `pagination_class` overrides
anywhere in the backend and found none, so any list not paginated client-side
is a choice made in a custom `@action` (bypasses `ListModelMixin` entirely,
e.g. `class-arms/{id}/subjects/`) or a deliberate `page_size` cap, never a
backend restriction.
- **Already correct, no changes**: Students, Staff, Admins, Parents,
  Invitations, Audit Logs, Payment Log and Result Review Queue all already
  paginate properly — either real server paging with `PaginationControls`, or
  (Review Queue) the documented full-fetch-then-client-sort exception. Also
  checked and confirmed genuinely bounded, with existing reasoning comments
  already explaining why no pagination UI is needed: fee items per class,
  academic sessions, grading systems, subjects, classes, a student's waivers,
  a student's payment history (`page_size=100`, explicitly reasoned — "a
  student accumulating more than 100 payments would need one per week for two
  years"), arm subjects/assignments (unpaginated custom actions by design),
  and Platform Staff (created only via `manage.py createsuperuser` — a
  handful of people, ever).
- **Fixed — silently capped at one page with no way to see more:**
  - **Platform → Schools** (`schools-list-page.tsx`): was `page_size=100`,
    no UI, no disclosure of a larger total. Added `getPlatformSchoolsPage`/
    `usePlatformSchoolsPage` (kept the old bare-array
    `getPlatformSchools`/`usePlatformSchools` untouched — the Directory's
    school-picker `<select>` still uses it and has nowhere to put page
    controls) plus real `PaginationControls`.
  - **Platform → Directory (People)** (`people-page.tsx`): was `page_size=50`
    fixed to page 1, with an honest but dead-end "Showing 50 of 214 — narrow
    with search" note and no way to actually see the rest. Added a `page`
    param to `getPlatformPeople`, reset on school/kind/search change, replaced
    the note with `PaginationControls`.
  - **Platform → Demo requests** (`demo-requests-page.tsx`): was
    `page_size=100`, no disclosure at all beyond it — the riskiest of the
    three, since marketing leads are exactly the kind of list that grows with
    the business. Same treatment: `page` param, envelope response, reset on
    every filter change, `PaginationControls`.
- **Flagged, not changed — needs a design decision, not a mechanical fix:**
  **Announcements** (`announcements-page.tsx`) still fetches `page_size=100`
  with no UI. Its own comment already explains why converting it isn't a
  drop-in: the audience filter has no server equivalent and runs client-side
  over the whole fetched set, and results are grouped by day across that same
  set — paginating server-side would either silently hide audience-filtered
  matches sitting on a page not yet fetched, or split a day's notices across
  pages. Left as-is pending a decision on what the audience filter does once
  this is server-paged (move it server-side, or accept it becomes
  page-scoped).
- Clean `tsc`, `eslint`, `build` across every touched file.

**"Take register" showing for subject-only teachers, plus a systemic fix for
slow-feeling navigation (2026-09-04).**

**1. The register button.** `register-status-list.tsx` (the dashboard's
"Today's registers" card body) was already correctly filtered to form classes
only — its own comment says so, and `use-teacher-overview.ts` explicitly
filters `registers` on `isFormClass` before handing it over, with a comment
explaining why: "the backend authorises any teacher to mark any arm... but the
daily register belongs to the form teacher." Two places right next to that
correct filtering didn't get the same treatment:
- `teacher-home.tsx`'s card **header** button ("Take register", linking to
  bare `/attendance`) was gated on `classes.length > 0`, not
  `registers.length > 0` — so a subject-only teacher (zero form classes, empty
  `registers`) still saw the button, even though the exact same screen's
  greeting line above it was already correctly gated on `registers` for this
  exact reason. Fixed to match.
- `my-classes-page.tsx` rendered a "Take register" button on **every** class
  card unconditionally, form or subject-only. Gated on `klass.isFormClass`,
  consistent with the same principle stated in `register-status-list.tsx`.

**2. Slow-feeling navigation, scanned app-wide as asked.** Read
`attendance/page.tsx` and `my-classes/page.tsx` looking for server-side
backend calls that could block a route transition — found none; both are
cheap (`await searchParams` or nothing at all), so the delay isn't a slow
fetch blocking the server render. The actual cause: **zero `loading.tsx`
files existed anywhere in this app** (`find src/app -name loading.tsx` —
nothing). Every route under `(dashboard)` and `platform` reads `searchParams`
server-side (the established pattern this session's own earlier work relied
on for `/attendance` and `/fees`), which makes each one a dynamic page Next
has to render on the server before it can send anything back — and with no
`loading.tsx`, there is no Suspense fallback for that wait, so the OLD screen
just sits there giving no indication a click did anything until the ENTIRE
new page arrives. Confirmed in Next's own docs
(`file-conventions/loading.md`): `loading.tsx` wraps `page.tsx` in an implicit
`<Suspense>` and its fallback is prefetched, showing immediately on
navigation rather than after the wait. (`unstable_instant`/Cache Components,
also in the docs, would go further but requires `cacheComponents: true` in
`next.config.ts`, which this app doesn't have — out of scope for what was
asked here.)
- Added `components/shared/route-loading.tsx` (a small centered spinner —
  `loading.tsx` takes no props, so it can't name the resource the way in-page
  "Loading fees…" text elsewhere does) and a `loading.tsx` re-exporting it in
  **every** route segment under `(dashboard)` (71) and `platform` (8) — 79
  files, generated from one template since the content is identical in each;
  this is new-file creation, not the regex-rewrite-of-existing-JSX pattern
  CLAUDE.md warns against, so the usual hand-edit-every-hunk caution doesn't
  apply the same way here. `(auth)` routes (login, signup, etc.) were left
  alone — lightweight forms, not part of the reported flow, and not
  `searchParams`-driven the same way.
- **Secondary, unfixed observation**: `useTeacherOverview()` (the dashboard's
  own data hook) fires one `getAttendance` plus one `getRoster` request **per
  class** the teacher has, in parallel — already reasoned about in its own
  comment as "bounded by their own teaching load," which is true, but Django's
  dev server (`runserver`) handles requests serially by default, so a handful
  of classes can genuinely queue up behind each other locally in a way that
  wouldn't happen against a production WSGI/ASGI server with real concurrency.
  Not changed — no code bug, and batching this into one backend endpoint would
  be a `SchoolOS-backend` change outside this workspace — but worth knowing if
  the dashboard specifically (as opposed to the routing-delay fixed above)
  still feels slow after testing against a production build.
- Clean `tsc`, `eslint`, `build` across all 79 new files plus the two touched
  components.

**Fee item + status filter and real pagination on payment history
(2026-09-04).** Was `getStudentPayments(studentId)`, `page_size=100`, no UI —
explicitly flagged in its own comment as a deliberate cap, and the same class
of gap as the Payment log's own before this session's earlier fix.
- Made `PaymentHistory` self-contained rather than threading filter/page
  state through three separate parent components: it now owns its query
  directly (`studentId` + optional `canFilterByFeeItem` props) instead of
  receiving a pre-fetched `UseQueryResult<Payment[]>`. `getStudentPayments`
  and `useStudentPayments` gained `page`/`status`/`fee_item` and now return
  the full envelope. `LedgerPanel` no longer takes or forwards a `payments`
  prop at all — one fewer thing three call sites had to wire up identically.
- **The fee-item filter is gated behind `canFilterByFeeItem` (default
  `false`), not shown by `canViewFees` alone.** Populating its dropdown means
  listing this school's fee items (`GET /fee-items/`), which requires the
  admin-only `view_fees` **school permission** — a real permission the bursar
  screen's `canViewFees` already *is* (`useHasSchoolPermission("view_fees")`
  in `student-fees-page.tsx`), so that screen passes
  `canFilterByFeeItem={canViewFees}`. But `LedgerPanel`'s `canViewFees` prop
  means something different in the parent/student screens
  (`child-fees-page.tsx`, `my-fees-page.tsx`) — there it's hardcoded `true` as
  a business decision ("a parent/student may see their own child's/own
  payment history"), not a permission check, and neither persona can ever
  hold `view_fees` at all. Passing the same value for both would have sent a
  parent's Fees screen straight into a 403 the moment they touched the
  dropdown. Both screens simply omit the prop, so they keep the status filter
  and pagination (no extra permission needed for either) without the
  fee-item one.
- Status filter and fee-item filter both reuse the exact shape already built
  for the Payment log tab (`payment-log-tab.tsx`, above) — same status enum,
  same `useFeeItemsForPeriod` (scoped to the caller's own current term,
  labelled `name — class_name`).
- `PAGE_SIZE = 10`, smaller than the Payment log's 25: this is one student's
  history, not the whole school's, and a shorter page reads better on what's
  usually a handful of rows.
- Clean `tsc`, `eslint`, `build` across every touched file (api, hook, three
  page components, `LedgerPanel`, `PaymentHistory`).

**My Classes' CTA made per-class-role instead of one fixed button
(2026-09-04).** Was always "Take register" (gated on form-class-only, fixed
earlier the same day) even for a class where the teacher only takes a
subject and has no register of their own. Now shows one button per hat the
teacher actually wears in that specific class: "Take register" when
`isFormClass`, "Enter scores" when `subjects.length > 0`, both side by side
(not stacked) when a teacher is both the form teacher and a subject teacher
in the same arm — two short labels read fine at half card width, and it
avoids the card growing taller just for holding both roles. Neither shows
when a class card represents neither (shouldn't happen given how `useMyClasses`
builds the list, but the gate costs nothing).
- "Enter scores" links to bare `/results`, not a deep link the way "Take
  register" carries `?arm=`: score entry (`score-entry-page.tsx`) has no
  searchParams support at all today, unlike attendance/fees, and that file is
  one of the four documented 150-line exceptions this session has repeatedly
  been careful not to touch without a clear, contained reason. Wiring up
  arm-scoped deep-linking there is a reasonable follow-up if wanted, but
  wasn't part of what was asked here — flagging it rather than quietly
  half-building it.
- Clean `tsc`, `eslint`, `build`.

**`public/sw.js` finally touched — the offline date-revert bug had a second,
more common trigger than the one already fixed (2026-09-04).** Reported: load
several days' registers while online, go offline, reselect ANY of those
already-loaded dates — it snaps back to today instead of showing what's
sitting right there in cache. This is different from the earlier-fixed case
(picking a date NEVER loaded before) — this is a date that genuinely WAS
cached, which should just work.
- **Root cause**: `networkFirst()`'s offline fallback used
  `cache.match(request, { ignoreSearch: true })` unconditionally. Its own
  comment explained why it was added — "every link into it carries the arm
  id... while what's cached is the bare /attendance from precache... ignoreSearch
  is what makes the register reachable at all" — but the premise underneath
  that ("the server returns the same document for /attendance whatever ?arm=
  says") was already established as false earlier this session:
  `attendance/page.tsx` (and `fees/page.tsx`) genuinely bake `?arm=/?date=`
  into server-rendered props. `ignoreSearch` doesn't distinguish `today`'s
  cached entry from `2026-08-30`'s — it matches whichever one the Cache API
  happens to return first for that pathname, and in practice that's the
  precached bare `/attendance` (installed with no params, so its baked-in
  date defaults to today) — which is exactly "reverts to today," every time,
  regardless of which real date was clicked.
- **Fixed**: try an exact match first (`cache.match(request)`, no
  `ignoreSearch`) — since each `?arm=&date=` combination genuinely is
  distinct cached content, this now correctly finds that specific date's own
  entry when it was actually visited before. `ignoreSearch` was **not**
  removed, only demoted to a last-resort fallback for when the exact URL
  truly isn't cached — preserving the original case that comment was solving
  (a cold, offline-from-the-start device whose only cached copy is the bare
  precached shell) rather than regressing it to the generic `/offline` page.
- This, combined with the earlier fix in `attendance-page.tsx` (skip the
  URL-sync `router.replace()` while `unavailableOffline`), should now cover
  both halves of the original report: a genuinely-uncached date no longer
  triggers a doomed navigation at all, and a genuinely-cached date now
  resolves to its own correct content instead of whatever `ignoreSearch`
  happened to hit.
- Same reasoning applies to `/fees?student=&period=`, which reads
  `searchParams` the identical way — this is a general fix to `networkFirst`,
  not attendance-specific.
- `node --check public/sw.js` confirms valid syntax. **Not verified live** —
  still no browser in this session, and this is exactly the file CLAUDE.md
  flags as fragile, hand-written, and untested; the reasoning above is as far
  as static analysis can go. A real offline click-through (load several dates
  online, go offline, reselect each) is the only way to be sure — please
  test before trusting this fully.

**Three unrelated reports in one message, all fixed (2026-09-04).**

**1. Random forced logouts, mid-session.** Reported alongside a real lead: the
Network tab showed a failed call to the refresh endpoint right before the
redirect to `/login`. Traced to exactly two places in the whole app that ever
POST to `ENDPOINTS.REFRESH` — `token-refresh.ts`'s managed, single-flight
interceptor, and `auth-handoff-view.tsx`'s own explicit `rotate()` call, which
exists to blacklist the refresh token that travelled in the apex→subdomain
handoff URL fragment as fast as possible. That page ran `rotate()` and
`warmSchool()` (a `getSchoolDetail` call) via `Promise.allSettled`, genuinely
in parallel — the comment justifying that called them independent, but
they're not: `warmSchool()`'s request goes through the same `apiClient`, so
if it ever 401s for any reason, the ordinary interceptor reacts by
independently posting the *same* refresh token to the *same* rotate endpoint
`rotate()` is also mid-flight on. The backend accepts whichever arrives
first and rejects the second as blacklisted — and a rejected refresh reads as
a dead session, triggering `forceLogout()` seconds after a successful
sign-in.
- **Fixed** by making it sequential — `await rotate(); await warmSchool();`
  — so the token has already turned over exactly once by the time
  `warmSchool()`'s request is even sent, closing the window where the two
  could collide.
- **Also hardened `token-refresh.ts` itself**, since the same shape of race
  isn't confined to this one page: two tabs open at once, both reading the
  same localStorage-persisted refresh token, can independently race to rotate
  it the identical way. `refreshAccessToken()` now checks, on a rejected
  refresh, whether the store's refresh token has since changed from the one
  it just sent — if it has, someone else already won that race and rotated
  successfully, so it recovers with the access token now sitting in the
  store instead of forcing a logout on a token it already knows is stale. A
  genuinely dead session (nothing else has touched the store) is unaffected
  and still logs out exactly as before.
- Checked that these are the *only* two `ENDPOINTS.REFRESH` call sites in the
  frontend (grepped for it) — there is no third place carrying this same
  risk today. Clean `tsc`, `eslint`. **Not verified live** — no browser, and
  this is fundamentally a timing race; the reasoning is sound but only real
  multi-tab / handoff testing would confirm the window is actually closed.

**2. Behaviour trait creation rejected as a duplicate against its own
deactivated predecessor.** Reported precisely: delete a trait that has
ratings (backend deactivates rather than deletes — `TraitCategoryCard`'s own
comment already says so), then add a new one with the same name at the same
level — rejected with "One or more trait names/orders already exist for this
level and category," even though the old one is `is_active: false`. Checked
`results/services.py:1234-1243` directly: the backend's uniqueness check is
explicitly scoped to `is_active=True`, confirming the user's own diagnosis
exactly — this was a frontend bug, not a backend one.
- **Root cause**: `trait-settings-page.tsx`'s `addTrait` computed the new
  trait's `order` as `activeTraits.length + 1` — a count, not a maximum.
  Deactivating a trait in the middle of the sequence (order 3 of 5, say)
  leaves a gap without shrinking anyone else's order, so the active list
  drops to 4 items but the highest real order in use is still 5. Counting
  gave `4 + 1 = 5` — exactly the order an existing *active* trait already
  holds, tripping the same validation the deactivation was supposed to have
  cleared.
- **Fixed** to `Math.max(0, ...activeOrders) + 1`, the same shape
  `session-card.tsx` already uses correctly for adding a period to an
  existing session — grepped the codebase for the same `.length + 1`
  pattern elsewhere (`arm-utils.ts`, `use-add-session.ts`,
  `grading-system-card.tsx`) and confirmed none of the others share this bug:
  `arm-utils.ts` already maxes over letter codes, and the two grading/session
  spots reassign a whole freshly-submitted array's indices rather than
  extending a stale filtered view, so there's no gap to collide with. Isolated
  to traits. Clean `tsc`, `eslint`.

**3. Fee-item filter on payment history couldn't reach a previous term's fee
items.** Confirmed by the user directly: fee items are scoped to (class,
academic_period) and don't roll forward, so a past term's "Tuition" is a
genuinely different record from this term's — and `useFeeItemsForPeriod` was
only ever called with the *current* period, with no way to ask for another.
- Added a `TermPicker` to `PaymentHistory`, shown alongside the fee-item
  filter (bursar-only, same `canFilterByFeeItem` gate) — its own independent
  term selection, not synced to the ledger's, matching the fee-items settings
  page's own pattern. Changing term resets the fee-item selection, since the
  previously-picked id wouldn't match any option in the new term's list.
  Options now read `name · class_name · session_name academic_period_name`
  (e.g. "Tuition · JSS 1 · 2024/2025 1st Term") instead of just
  `name — class_name`, so it's clear which term's copy is selected once more
  than one is in play. Filtering by a specific fee item still narrows
  payments by that exact id, which is how a previous period's payments get
  reached at all — payments themselves carry no period field or filter, as
  the user's own note on the API confirmed.
- Clean `tsc`, `eslint`.

Clean `build` too, across all three fixes.

**Result Review's subject filter: repeated labels and no arm-narrowing
(2026-09-04).** Two reports at once, both in `use-review-queue-view.ts`.
- **"Mathematics" appearing twice with no way to tell them apart.** Not a
  frontend dedup bug — `subjects` was already keyed by subject id, which
  can't produce a literal duplicate id. Checked `academic/models.py`:
  `Subject` is "scoped to a level" and unique per `(school, name, level)`
  **only while active** — so two genuinely different subject ids can render
  with the identical name, either because two different levels each define
  their own "Mathematics", or because a deactivated subject (kept for its
  historical scores — the exact shape behaviour traits already had this
  session) collides in name with its own active replacement. Either way nothing
  in the dropdown told them apart.
- **Subject options weren't narrowed by the Class filter.** `subjects` was
  built from `allSubmissions` unconditionally, never from `armId`, so picking
  a specific class still offered every subject anyone teaches anywhere.
  Confirmed against `academic/models.py`: `Subject` is level-scoped, not
  arm-scoped, so a class's subjects genuinely are a subset of the school-wide
  list — no backend gap, and no extra request needed either: `ResultSubmission`
  (what this screen already fetches in full for the term) already carries
  `class_arm`, `class_name`, `subject`, and `subject_name` on every row, which
  is everything both fixes need.
- **Fixed**: `subjects` now filters by `armId` first, then only appends a
  disambiguator when a name genuinely collides with another in the resulting
  list. The disambiguator is every distinct `class_name` that subject id's OWN
  submissions span (not just one) — Subject isn't arm-scoped, so a single id
  routinely covers several classes already, and naming only one would imply a
  narrower scope than picking it actually filters to. Picking a class now also
  clears any selected subject that isn't taught there, rather than leaving a
  selection absent from its own now-narrower dropdown.
- Clean `tsc`, `eslint`, `build`.

**Result Review switched from fetch-the-whole-term to real server pagination,
at the user's explicit request (2026-09-05).** Reported plainly: the review
queue was calling every page of the term before rendering anything, and
should call one page, render, and only fetch the next on a Next click. This
directly reverses a design decision made and explained earlier the same day
(2026-09-03/04) — the user chose real pagination over that design's guarantee
with the tradeoff already understood, so this implements it rather than
re-litigating it.
- **What's genuinely lost, and why it can't be worked around**: the queue's
  priority sort (submitted-and-awaiting first, across the whole term) and the
  "N awaiting your review" figure both depended on holding the complete term
  in memory. Checked `ClassArmSubjectResultSubmissionViewSet` directly
  (`results/views.py:108-109`): `filterset_fields = ['class_arm', 'subject',
  'academic_period']` — no `status`, and no ordering param at all — so there
  is no cheap request that returns "how many are submitted" or "sorted by
  what needs review" across the full term without fetching all of it, which
  is exactly what was asked not to do. Both are now scoped to whatever page
  is loaded: still sorted within a page (`useReviewQueueView`), and the label
  reads "N awaiting your review **on this page**" rather than an unqualified
  total, so it doesn't overclaim. Logged as a backend ask (add `status` to
  `filterset_fields`, and/or an ordering param) for whoever picks it up.
- **Split into two hooks in `use-review-queue.ts`** rather than replacing the
  old one outright: `useReviewQueue(periodId)` — the original fetch-every-page
  loop — turned out to be load-bearing for two OTHER screens that genuinely
  need the whole term (`useResultsProgress`'s outstanding/awaiting/approved
  counts on the admin/teacher home screens, and Publish Results' own progress
  reasoning) — caught by `tsc`, not missed. Left untouched. New
  `useReviewQueuePage(periodId, page, filters)` is what the review queue's own
  table now uses — one page, filtered server-side (`class_arm`/`subject` are
  in `filterset_fields`, so narrowing by either is a real query param, not a
  client-side slice).
- **The Subject filter's options needed a new source entirely**, since they
  used to be derived from the very submissions list this rework removed.
  Reused two already-cheap, already-existing sources instead of adding a new
  endpoint: the school's own subject catalog (`useSubjects`) when no class is
  picked, or that specific class arm's own subjects
  (`useArmSubjects` → `GET /class-arms/{id}/subjects/`, already used by
  Teaching Assignments, needs no permission beyond school membership) once
  one is. The arm-scoped case is more precise than filtering the catalog by
  level would have been — a class doesn't necessarily offer every subject its
  level defines. New file: `use-review-queue-subjects.ts`.
- Clean `tsc`, `eslint`, `build`. Answering the same question this session
  already established as the right one to ask up front: no new backend
  contract was needed anywhere in this rework — everything came from
  endpoints and fields already confirmed to exist.

**Privacy/Terms acceptance added to signup (2026-09-05).** Checked
`UserRegistrationSerializer` (`accounts/serializers.py:40`) first — no field
for this exists on the backend, so it's a client-side-only gate: a required
checkbox linking to `/terms` and `/privacy` (both live pages already), added
to `signupSchema` as a `.refine` alongside the existing password-match check.
`accepted_terms` is deliberately never sent to the server — `signup()` in
`auth-api.ts` already builds its POST body by explicitly naming each field
rather than spreading the form values, so adding the field to the schema and
form didn't require touching the payload construction to keep it out.

**TeacherPicker now explains why a searched-for teacher doesn't appear
(2026-09-05).** Reported precisely: assigning a form teacher on a class arm,
searching for someone who's really a subject-only teacher, the backend
genuinely has that person (`getTeachers` returns them, active and real) but
the picker silently shows nothing — indistinguishable from "no such teacher."
- **Root cause**: `TeacherPicker` is a shared, load-once/filter-locally
  component (used here and, separately, for assigning a subject teacher) —
  its own comment already said each caller pre-narrows the list before
  handing it over. `useClassTeacherCandidates` fetches every active teacher,
  then `.filter(canBeClassTeacher)`s it down to `teacher_type` "class"/"both"
  only (the backend genuinely rejects "subject" —
  `AcademicService.assign_class_teacher`, so this restriction itself is
  correct) — but discarded the excluded ones entirely rather than keeping
  them, so the picker's own search had nothing left to explain a miss with.
- **Fixed generically on `TeacherPicker` itself**, not just the one caller:
  two new optional props, `excludedFrom` (the wider pool the caller narrowed
  `teachers` from) and `excludedReason` (why one specific match there isn't
  offered). When a search comes up empty against `teachers`, it now also
  checks `excludedFrom` — a real match there renders the specific reason
  instead of the generic "No teachers match that search."
  `useClassTeacherCandidates` now returns `{ eligible, all }` instead of
  discarding `all` (same single fetch, zero extra requests — the data was
  already in hand), and the form-teacher dialog explains "X is a subject
  teacher only — only a 'Form teacher' or 'Both' teacher can lead a class."
  Applied the identical fix to the OTHER `TeacherPicker` caller
  (`assign-subject-teacher-dialog.tsx`, assigning a subject teacher) for the
  same class of miss — searching for a teacher already assigned to that exact
  subject-and-arm used to look the same way; it now says so.
- Clean `tsc`, `eslint`, `build`.

**School Switcher didn't change subdomain (2026-09-05).** Reported precisely:
a teacher at both Blossom Academy and FGGC, signed in on
`bloosom.myschoolos.io`, picks FGGC from the switcher — expects to land on
`fggc.myschoolos.io`, stays on Blossom's subdomain instead.
- **Root cause**: `useSwitchSchool` reused the shared `resolvePostAuthPath`
  (login/verify-otp/create-school/accept-invite's post-auth destination
  resolver), whose own comment already says why it's "always same-origin
  now": those four flows only ever run on the origin the session already
  belongs to, so never crossing origins is correct there — tokens don't
  travel with a plain redirect, and `resolveNextStep`'s own comment records
  exactly this breaking multi-school login once before (fixed by removing the
  hand-off, not by carrying tokens across). Switching schools is the one case
  where that assumption doesn't hold: it's specifically about landing
  somewhere that ISN'T the current membership, so "stay on this origin" is
  wrong exactly when it matters — on a school's own subdomain, switching to a
  DIFFERENT school. The new tokens got written into the WRONG school's
  origin-scoped localStorage (silently stranding them there for anyone who
  revisits that subdomain directly before next logging in), and the browser
  never navigated anywhere.
- **Fixed** by reusing the *other* existing cross-origin mechanism this app
  already has for exactly this problem — the apex→subdomain hand-off after
  login (`lib/auth/handoff.ts`, `/auth-handoff`, hardened against a real race
  earlier this same day). `useSwitchSchool` now checks
  `getCurrentSchoolSlug()` against the newly-switched-to school's own slug;
  when they differ, it carries the fresh token pair across via the handoff
  URL fragment instead of applying them locally at all, landing on the new
  school's own subdomain, which stores them there itself. Staying on the
  current origin (apex, or already the right subdomain) keeps the exact
  original behavior.
- Needed the new school's slug BEFORE deciding whether to apply the new
  tokens locally — but the normal `getSchoolDetail()` goes through
  `apiClient`, whose request interceptor unconditionally attaches whatever
  token is CURRENTLY stored (still the OLD school's, at that point), which
  would ask "what school is this" with the wrong identity. Added a one-off
  raw `axios.get` with the NEW access token as an explicit header,
  bypassing that interceptor entirely rather than working around it.
- Clean `tsc`, `eslint`, `build`. **Not verified live** — no browser in this
  session, and this genuinely needs two schools open in it to reproduce; the
  same static-analysis caveat as every session change to auth/token-handling
  code this app already has.

**Roster wasn't period-scoped, so a past-term screen showed today's students
instead of who was actually in the arm that term (2026-09-05) — backend
change landed same day, frontend side here.** Reported precisely, backend
first: `GET /api/students/?class_arm_id=` always resolved the CURRENT
session's roster, with no way to ask for a past one. A student promoted
Creche 2 → Nursery 1 disappeared from last term's Creche 2 roster on Publish
Results (their real class that term) and wrongly appeared in Nursery 1's
instead — unpublish itself was correct (it keys off class_arm + academic
period, not the roster), only the displayed list was wrong. Backend now
accepts an optional `academic_period_id` alongside `class_arm_id`: omitted,
current session (unchanged, correct for attendance and the plain directory);
passed, that period's actual enrollment.
- `getRoster`/`useRoster` (`attendance-api.ts`, `use-register.ts`) gained an
  optional `academicPeriodId` param, left out of the query key entirely when
  absent rather than appended as `undefined` — so attendance's own call,
  which must never pass it, keeps the exact cache key it always had; nothing
  about its offline behavior changes.
- **Fixed**: `publish-results-page.tsx` now passes `term.periodId` — the
  screen this was reported against, and the one with a real term picker.
  `submission-scores-dialog.tsx` (Review Queue's "view scores" dialog) had the
  identical bug, not named in the report but found while checking every
  `useRoster` call site: it already reads `submission.academic_period` for
  the scores query on the very next line and simply never passed it to the
  roster call beside it. A reviewer opening an old submission would see
  today's class list rather than who actually sat that subject the term it
  was submitted — fixed the same way.
- **Deliberately left unchanged**: `attendance-page.tsx` (explicitly
  instructed not to), and `score-entry-page.tsx` / `behaviour-page.tsx` /
  `principal-remarks-page.tsx` — the report named these as candidates only
  "if they pick a past term," and checked each directly: none has a term
  picker at all (`grep` for `TermPicker`/`useTermSelection` — none), all three
  are current-term-only by the same design already established for score
  entry ("a score always belongs to the term that is current... back-dating
  is a correction, not routine entry"). Current session and current period
  necessarily agree for these, so passing the param would be a no-op change
  to files that don't need it.
- Publish Results' own empty-state copy ("No students are enrolled in
  {class} for this term") already said "for this term" before this fix — it
  just wasn't true yet. No copy change needed; the data fix is what makes it
  accurate.
- Clean `tsc`, `eslint`, `build`.

**Two unrelated reports, both fixed (2026-09-05).**

**1. Behaviour ratings lost on category tab switch.** Reported precisely:
rate a student in Affective, don't save, toggle to Psychomotor and back —
the Affective entries are gone.
- **Root cause**: `behaviour-page.tsx`'s `seedKey` (the render-time draft-seed
  key, same pattern as the score/register drafts) was
  `` `${arm.classArmId}|${currentTerm.id}|${category}` `` — including
  `category`. Switching tabs changed the key, which the seeding logic reads
  as "different data source, reseed from the server" — and a reseed replaces
  the WHOLE draft object with server-confirmed values only, not just the
  traits the new category happens to show. But `useTraitRatings` fetches
  both categories together in one request (a trait carries its own category;
  the ratings query doesn't take one), and `draft` is keyed by
  `"studentId|traitId"`, so entries from both categories already coexisted in
  it without collision. Category was never a second data source — it's a
  pure display filter (`visibleTraits`) over the one draft — so keying the
  reseed on it was wiping out whichever category's unsaved ratings weren't
  just saved, on every single tab switch.
- **Fixed** by dropping `category` from `seedKey`. The draft now only reseeds
  when the arm or term actually changes, exactly as intended; switching
  category tabs no longer touches it at all.
- Clean `tsc`, `eslint`.

**2. Admin dashboard KPI cards stuck "loading" forever for an admin missing
the permission behind them.** Reported with a concrete, better-than-asked-for
UX call to make: friendly message, or show only what the admin can see —
recommended and built the latter, since it's the more polished of the two and
was the user's own preferred framing.
- **Root cause, two parts**. First: `getOverviewStats()` fired all four KPI
  fetches in one bare `Promise.all` with no permission awareness. Total
  Students and Total Staff go through `StudentProfileViewSet`/
  `TeacherProfileViewSet`, both gated on `HasSchoolPermission` — so either
  one 403s outright for an admin missing `view_students`/`view_staff`, which
  rejects the WHOLE `Promise.all` (Fee Collection was already the one
  exception, with its own try/catch returning `[]` on a 403 — its comment
  says exactly why: "an empty chart is the right answer for 'not allowed'").
  Second, and what actually produced the stuck-forever symptom:
  `KpiCards`' render check was `isPending || !data` — it never looked at
  `isError` at all, so a rejected query and a still-loading one rendered
  identically: four skeletons, permanently. Confirmed the trigger is the
  ordinary case, not an edge one: `DashboardHome`'s own admin check is
  `personas.includes("admin")`, with no permission floor — a roleless admin
  (a real, named case in this codebase: "a roleless admin has no
  permissions") reaches this exact screen.
- **Fixed two ways together**: each KPI now checks its own school permission
  client-side FIRST (`useHasSchoolPermission`, the same mechanism every other
  screen in this app already uses to decide what an admin can do) and simply
  never fetches a figure the caller's role doesn't grant, rather than
  fetching it and hiding the result after a refusal — `getOverviewStats` now
  takes a `permissions` argument and returns `permitted: false` for whichever
  it was told to skip. Attendance Today got the same treatment even though it
  doesn't literally 403 (`AttendanceRecordViewSet` has no permission-string
  gate, just a queryset that returns nothing for an admin without
  `view_attendance`) — showing "0% today" to someone who can't see any
  attendance record is the identical problem in a different shape.
  `KpiCards` now filters to `permitted` tiles, shows a plain "you don't have
  permission to view the school overview" message if that leaves nothing at
  all (the roleless-admin case), and — independently, since this protects
  against ANY unexpected failure, not just a permission one — finally checks
  `isError` and renders the shared `ErrorState` instead of looping forever on
  a genuine server error too.
- `useOverviewStats` waits on `/me` (`enabled: !mePending`) before firing,
  since `useHasSchoolPermission` reads `false` while `/me` is still loading —
  without that wait, an admin who DOES hold every permission would still
  fetch nothing on the very first pass and need a second, permission-aware
  refetch once `/me` landed.
- Clean `tsc`, `eslint`, `build`.

**`/announcements` added to the service worker precache (2026-09-05).** Not
reported as a bug in words — shown as two DevTools screenshots: one on
`/dashboard` (online, mid-prefetch of `/announcements`), the next navigating
to `/announcements` while genuinely offline and landing on the generic
`/offline` fallback page — sidebar and all gone, not the in-app "hasn't
loaded here before" experience the other precached routes get. Checked
`PRECACHE_URLS` directly: `["/offline", "/attendance", "/dashboard",
"/my-classes", "/results"]` — `/announcements` was simply never in it, so a
first-ever offline visit has nothing cached to fall back to at all, and
`networkFirst`'s `fallbackToOfflinePage` branch is the only thing left to
serve.

**Reverted, then resolved differently, once the user clarified two things
(2026-09-05):** Announcements was never meant to work offline at all —
initially added it to `PRECACHE_URLS` on the reasonable-looking assumption
that "lightweight, frequently-visited" was the bar every other entry met, but
that's not actually the criterion; reverted once corrected. The real bar,
confirmed by checking each candidate's hooks directly: does the screen have
its own offline-draft/paused-mutation handling at all? Without one, serving
the page shell from cache while genuinely offline just trades a clear "you're
offline" message for a page that loads and then hangs on its own data fetch —
worse, not better. Announcements has no such handling. Asked which scope was
intended rather than guessing further, since this is a product decision, not
a technical one: kept today's four as-is and added `/results/behaviour`,
which — confirmed directly — has the identical local-draft-plus-paused-queue
shape as score entry (and was fixed for a real draft bug earlier this same
session), unlike the rest of Results (review, publish, broadsheet, remarks,
leaderboard), which are admin desk-tasks with no offline handling built in at
all and were explicitly ruled out for the same reason Announcements was.
Updated the file's top header comment too, which had been stale since before
this session (still said "attendance and score entry" as the whole scope,
predating Dashboard/My Classes already being in `PRECACHE_URLS`) — now points
at `PRECACHE_URLS`'s own comment instead of restating it, so the two can't
drift apart again.

**Separately: the second screenshot's report of "he said he was online and
still got the offline page" is a real, understood characteristic, not a new
bug** — confirmed by reading `networkFirst()` itself. It makes exactly one
`fetch()` attempt with no retry, and does not check `navigator.onLine` at
all; ANY failure (a dropped packet, a slow DNS lookup, one flaky moment on a
weak connection — not necessarily "no network" in the OS sense) is caught by
the identical `catch` block that handles genuine offline, with no way to
tell the two apart. So a person whose device reports "online" but whose
network is momentarily degraded sees precisely the same fallback as someone
who is truly offline — the user's own "maybe it's his network" read is very
likely the correct explanation. Not changed: a fix (checking
`self.navigator.onLine` before deciding whether a failure means "truly
offline" vs. "retry once, this might be transient") is a real, scoped
possible improvement, but wasn't asked for here and touches the same
fragile, untested file again — flagged rather than built speculatively.

`node --check public/sw.js` confirms valid syntax throughout. **Not verified
live** — same caveat as every change to this file this session.

**Landing page: "See a sample report card" wired to a real file
(2026-09-05).** Was `href: "#demo"` — an in-page anchor to the book-a-demo
section, not an actual sample. Recommended keeping "See" over "Download" and
opening in a new tab (PDFs render natively in-browser; a visitor can still
save it themselves from there, and forcing a download is more friction for a
"let me peek at this" CTA than the ask warrants) — user agreed.
- `data/capabilities.ts`: report-card wedge's `cta.href` now
  `/sample-report-card.pdf`, plus a new `newTab: true`/`false` field added
  to all three wedges' `cta` objects (uniformly, not just the one that needs
  it — the array is `as const`, so giving only one entry the extra field
  would have turned `CapabilityWedge`'s inferred type into a union missing
  the property on the other two branches).
  `CapabilityWedge.tsx` spreads `{ target: "_blank", rel: "noopener
  noreferrer" }` onto the anchor only when `newTab` is set, so the other two
  CTAs (`#demo` anchor, `/book-demo` route) are unaffected.
- **File still needs to be placed by the user**: `public/sample-report-card.pdf`
  — outside this session's file access (it exists on the user's machine, not
  yet in the repo). The code is correct and ready the moment it lands there;
  nothing else needs to change.
- Clean `tsc`, `eslint`, `build`.

**Capabilities section redesigned to show real product screenshots
(2026-09-05).** Prompted by 8 screenshots pasted into chat (Broadsheet,
Attendance, Dashboard, Audit Log, Announcements, Payments, Result Review,
Leaderboard) with an open question — which matter, and where. Asked which of
three placements before touching anything (the hero mockup, a new standalone
section, or the existing Capabilities tabs), recommending the third: the
hero's animated mockup (`HeroSurface.tsx`) is a well-crafted, on-brand,
reduced-motion-aware illustration, not a screenshot, and swapping it for a
real one (browser chrome, generic tables) would look less polished, not
more — while `CapabilitiesClient`'s three tabs (Results/Fees/Attendance)
showed text only when clicked, with no visual at all, which is the actual
gap. User agreed.
- **Split `CapabilityWedge` in two.** It used to be one card per tab, holding
  everything — eyebrow, heading, and (once active) body, bullets, and CTA —
  growing taller in place inside a 3-column grid. New shape: `CapabilityWedge`
  is now just the compact tab (eyebrow + heading, always the same height,
  whichever is active highlighted); a new `CapabilityDetail` holds the body,
  bullets, CTA, and — new — a screenshot, rendered once beside the tab list
  rather than inside whichever card happens to be open. Same tabs-beside-a-
  screenshot pattern most SaaS sites with a features section already use.
  `CapabilitiesClient` now lays the two out `lg:grid-cols-[minmax(0,320px)_1fr]`
  — tabs in a narrow left column on desktop, detail panel filling the rest;
  `sm:grid-cols-3` for the tabs on mobile, where the detail panel sits below.
- **Mapped the three wedges to specific screenshots** (from the eight
  shared): Results → Broadsheet ("every student, every subject, for the
  term" — the screenshot that most directly backs the wedge's own claim
  about computing positions and averages), Fees → Payments (the payment log
  with method/amount/receipt), Attendance → the register itself
  (Present/Absent/Late/Excused). Added `image`/`imageAlt` to each wedge in
  `data/capabilities.ts`, referencing `public/product/*.jpeg` paths (corrected
  from an initial `.png` guess once the user confirmed the actual files are
  `.jpeg`). Dashboard, Audit Log, Announcements, Result Review, and
  Leaderboard weren't used — the brief was "what matters," and these three
  are the ones the existing wedge copy is already about; the rest could be a
  good candidate for a future fourth wedge or a separate section, not folded
  in here without being asked.
- Plain `<img>`, not `next/image` — nothing else in this codebase uses it
  (every other image is a presigned S3 URL via a plain `<img>`, same as
  `school-logo.tsx`), so this stays consistent rather than introducing the
  one exception.
- **Files still need to be placed by the user**, same situation as the
  sample report card: pasted chat images don't land on disk as files this
  session can read or copy — `public/product/results-broadsheet.jpeg`,
  `public/product/fees-payments.jpeg`, `public/product/attendance-register.jpeg`
  (cropped to the app content, without the browser/DevTools chrome visible in
  the originals). The code is correct and ready the moment they land there;
  nothing else needs to change.
- Clean `tsc`, `eslint`, `build`.

**Reverted, same day, before any image was ever placed.** Asked to remove the
images and put the Capabilities section back exactly how it was. Restored
`CapabilityWedge.tsx` to the single-card, inline-expand version (eyebrow,
heading, and — once active — body/bullets/CTA all in one card, no split),
`CapabilitiesClient.tsx` back to the plain `md:grid-cols-3` layout, deleted
`CapabilityDetail.tsx` outright (confirmed no remaining references), and
removed `image`/`imageAlt` from all three wedges in `data/capabilities.ts`.
Kept the `newTab` field and the sample-report-card `href` change from
earlier the same day — those were a separate, already-confirmed request, not
part of "the images," and nothing here touched them. Clean `tsc`, `eslint`,
`build` again after reverting.

**Upcoming events replaced by Recent announcements on the admin home
(2026-09-24).** The card had no backend — there is no calendar/events module —
so it could only ever show "No upcoming events". The slot now shows the three
newest announcements (`dashboard/RecentAnnouncements`), which is the nearest
real thing: the `event` announcement category already lets a school announce a
PTA meeting or sports day, and the badge shows it. Three, not five, because a
notice row is three lines against Recent activity's two, so three of them is
about the height of that card's five and the pair sits level.
- Same `useAnnouncements` query as the board, so no extra request. A
  `post_notices` holder sees every notice in the school, including ones aimed at
  audiences they aren't in — right for an admin's "what has gone out" digest.
- Unlike `RecentNotices` (parent/student home), which returns null when empty,
  this card always renders: loading skeletons, `ErrorState` on failure, and an
  empty state that offers "Post one" to anyone holding `post_notices`. A hidden
  card would leave a blank cell beside Recent activity.
- The row and the tag-stripping helper were pulled out of `RecentNotices` into
  `communication/NoticeDigestItem` and `lib/plain-text.ts`, so the two digests
  share one row. `RecentNotices`' output is unchanged (diffed, not assumed).
- Removed as dead: `UpcomingEvents`, `useUpcomingEvents`, and the stub
  `getUpcomingEvents`. When a calendar module exists it is a new build, not a
  revival of these. Not verified in a browser — `tsc` and `eslint` only.

**Mobile fluidity pass (2026-09-24), from phone screenshots.** Two causes
covered nearly all of it. (1) A row with the name as the only shrinkable item,
beside a date, badge, dropdown or buttons that can't shrink: on a phone the name
was left ~90px and truncated. Fixed by giving the name its own line
(`basis-full sm:flex-1 sm:basis-0`, truncation from `sm:` up) on Result Review,
Teaching Assignments, Publish Results, Promotion and Sessions & Terms. (2)
Tables squeezing to fit instead of scrolling: Fees payment history now
`whitespace-nowrap`, subjects bulk edit has a `min-w-xl` floor. The grading
dialog's range row wraps (Remark drops to its own line) — five fixed widths
summed to more than the dialog, which also scrolled it sideways.
- **Dialogs that scroll as a whole carry their close button away with them**:
  `DialogContent` is `overflow-y-auto` and the X is absolutely positioned inside
  it. For a dialog with a table, use the `ReportCardPreviewDialog` shape instead
  (`flex flex-col overflow-hidden`, header/footer `shrink-0`, the table's own box
  `min-h-0 overflow-auto`). Done for the Result Review scores dialog.
- **The report-card preview overflowed because it is an A4 print template** —
  0.8cm padding then 5–8 column tables — in a ~290px iframe, so Grade fell off
  the right edge. The backend is read-only and the template is shared with the
  PDF, so `results/lib/fit-report-card-preview.ts` injects a stylesheet into the
  preview only: `html { zoom }` in steps keyed to the iframe's width (media
  queries inside an iframe read the iframe's width), aiming at a 420px layout.
  Scaling the whole document, rather than shrinking padding, is deliberate:
  `bold_header`'s header bleeds to the border with a hard-coded `-0.8cm` margin
  that no selector can scope to that template. The `compact` template's
  side-by-side tables are stacked below 420px.
- **Verified in headless Chrome, not just `tsc`.** Chrome is installed here, so
  the fit CSS was tested against the backend's *real* template CSS (read from
  `results/templates/report_cards/`) for all five templates at 286–340px, with a
  seven-column table. Two traps in doing this: a Tailwind breakpoint reads the
  *viewport*, so a "phone" panel inside a wide window silently renders the
  desktop layout — put each version in an iframe of the target width; and the
  first, coarse zoom made a 286px card unreadably small.
- **Second round, same day: register, score entry, leaderboard, broadsheet.**
  Rendered before touching them (static copies of the markup, compiled against
  the real `globals.css`, each in an iframe of the target width). That showed
  the problems were not all the same: the **register** really did truncate
  (`Ifean…`, `gda/06…`) because the four-way toggle (~150px) plus avatar and note
  button left the name ~40px, so the toggle now takes its own line under the
  name (rows are taller on a phone — the price of a readable name); the
  **broadsheet** did not truncate at all, its sticky name column grew to the
  longest name and covered over half the screen, so it is now a fixed 144px
  below `sm:` with names wrapping; the **leaderboard** and **score entry** were
  already fine at 360px with ordinary names and only got the same wrap-on-mobile
  treatment plus score entry's validation message moving under the field.
- **Grading dialog:** a hairline between ranges below `sm:` (each range is two
  lines there, so pairs blurred together) and the Grade placeholder shortened to
  "Grade" — "Grade (e.g. A1)" was clipped in its 80px box.
- **Recent activity** gained an "All activity →" link to the Audit Log, gated on
  `useCanAccess('/settings/audit-log')` (needs `view_audit_logs`). The counts stay
  at 5 activity / 3 announcements: measured side by side at desktop width, that
  pair ends level, while 3/3 leaves ~100px of dead space under activity and 5/5
  ~170px.
- **Still not done:** `needs-attention-list` and the platform screens use the
  same truncated-row pattern but weren't in the screenshots.

**Grading: one setup, many levels (2026-11-11, branch `grading`).** Admins had
to type the same components and grade scale once per level. The backend has no
bulk route (one `GradingSystem` per level), so `useApplyGradingToLevels` sends
one request per level, in turn, never stops on a refusal, and toasts each failed
level by name. Two entry points: the add form's level picker gains **"All N
levels without grading"** (`ALL_LEVELS` in `lib/grading-copy.ts`), and each card
has **Copy to other levels**, which creates on empty levels and PATCHes ones that
already have grading. Those start unticked, with a warning, so nothing is
overwritten by default. A PATCH is safe after scores exist: the backend's
`update_grading_system` matches components by name and updates them in place;
only ranges are fully replaced.

**Fees: copy to other classes (2026-11-12, branch `grading`).** Fee Structure
gains **Copy to other classes**: the class in view's active fees for the
selected term go onto the ticked classes, same term. The source's own level
starts ticked (JSS 1 → JSS 2, JSS 3), and each level has a Select all. No bulk
route, so `useCopyFeeItems` reads each target fresh, then creates one fee at a
time. It **only adds**: the backend refuses a second active fee of the same
name (case-insensitive) on a class and term, so a name the class already has
is skipped and its amount kept (`planClassCopy`). Copying to a *different term*
isn't built.

**Platform: School activity (2026-11-12, branch `grading`, `/platform/activity`).**
Shows which schools are using SchoolOS, quietest first, banded Active (≤7 days) /
Slowing (≤30) / Gone quiet / No activity. There's no "last active" field, so
it's one `GET /api/audit-logs/?school_id=…&page_size=10` per school (a
platform-only filter), and the newest entry whose actor is **not** a platform
admin counts. Staff actions (extend trial, wallet adjustments) are logged
against the school and would otherwise make a dormant school look alive;
verified live, where one school's newest entry was exactly that. Limits: reads
aren't audited, so a school that only views looks quiet; the school list is
`getPlatformSchools` (capped at 100), so N schools means N requests. A backend
`last_activity_at` on the school list would replace all of it with one call.

**Student lifecycle, offboarding, open passwords (2026-10-10).** Built against
backend `development` (`31108f6`, `6f91d3d`, both 2026-10-09; not on backend
`main` at the time). Handoff: `SchoolOS-backend/docs/student-lifecycle-frontend-handoff.md`,
checked line by line against the views and services.
- **Status changes moved off the profile PATCH.** `enrollment_status` left
  `StudentProfileUpdateSerializer`, and DRF drops unknown fields silently, so
  the old Edit Admission picker would have shown "Student updated" while
  changing nothing. It's gone. Status now goes through `ChangeStatusDialog` →
  `POST /students/bulk-update-status/`. That's one dialog for a single student
  (header "Change status") and for a batch (directory checkboxes →
  `BulkStatusBar`). The reason is required (`ReasonDialog`).
- **Legal moves are computed, not left to the 400.** `lib/enrollment-status.ts`
  mirrors `_is_legal_status_transition`: terminal (graduated / transferred /
  withdrawn / expelled) is one-way, and a no-op move is illegal. The endpoint is
  all-or-nothing, so the dialog offers only targets legal for *every* selected
  row (`commonTargets`), and a batch with anyone terminal is blocked in the bar
  with an explanation. Suspended is not terminal: still current, still billed.
- **Terminal students:** no status button, no Enrol / Move class. The class
  card says they've left. `current_class` still returns their last arm (no
  status filter in `get_current_enrollment`), so the card explains what that
  row now means instead of hiding it.
- **Correct name** (`PATCH update-name/`, `edit_students`) and **Delete**
  (`DELETE /students/:id/`, `delete_students`) are in `StudentHeaderActions`.
  Delete is for a mistaken create only. The backend refuses anyone with history,
  and its 400 already says to use a status, so it's surfaced verbatim.
- **Offboarding** via the shared `OffboardDialog` on teacher (`edit_staff`),
  admin (`manage_roles`) and parent (`add_students`) detail pages. The copy
  says whether this removes their last persona, because that's when the backend
  deactivates the membership and they can't sign in. **The backend has no
  self-check:** an admin could offboard their own admin persona and lock
  themselves out, so `AdminOffboardAction` withholds it for yourself and for the
  Owner (whose `is_owner` comes from the cached roles list, because the role
  summary on the admin detail lacks it). Teacher and admin profiles are deleted
  by offboarding, so those pages navigate away. The parent profile survives,
  so that page reloads as a former parent.
- **Navigate-away mutations invalidate with `refetchType: "none"`** (student
  delete, teacher/admin/parent offboard). An immediate refetch would hit the
  still-mounted detail query, 404, and flash `ErrorState` before the redirect.
  Lists refetch on mount because they're stale. **The parent offboard was
  missing this until 2026-10-15** (found by its new test). Its profile survives,
  but the *current-parent* lookup 404s for a former parent. React Query keeps
  the old data yet sets `isError`, and the page checks `isError` first, so it
  showed ErrorState until `router.replace` reached `?former=1`.
- **Former parents:** `GET /parents/` returns current parents only, and
  `?is_parent=false` returns *only* former ones, for detail as well as list.
  The parent directory has Current / Former tabs (`?view=former`), and a former
  parent's detail is `/parents/:id?former=1`. The Former tab sends **no**
  `is_active` filter: offboarding a parent-only member deactivates them, so the
  default "active only" would hide most of the list. Student detail badges
  `is_parent: false` links "Former parent" and drops "Primary contact". The
  student's own profile lists current guardians only. Former parents' links
  are read-only. Parent link/unlink on the parent page is now gated on
  `add_students` (it wasn't gated before, though the backend always required it).
- **Passwords: any non-empty password.** The backend emptied
  `AUTH_PASSWORD_VALIDATORS` and dropped every `min_length=8`. Five schemas
  each carried their own 8-char/upper/lower/digit/symbol rule, which would have
  rejected passwords the server accepts. They now share
  `lib/validations/password.ts` (`min(1)` only, since DRF still rejects blank).
- **Audit catalog 82 → 97, zero drift** (re-diffed against `audit/enums.py`
  programmatically, not by eye). Seven are from this backend change. Eight had
  drifted earlier: `student_note.*`, `class_arm.deactivated`,
  `subject.deactivated`, `school.access_extended`, `demo_request.*`. New
  `offboarding` category.
- **Re-admission** is a new profile. The add-student form now hints to use a
  new admission number and a blank email, since the old profile still holds
  both.
- `lib/api/endpoints/people.ts` passed 150 lines, so the student and
  student-note groups moved to `endpoints/students.ts` behind the same barrel.
- **Not verified live.** Docker Desktop wasn't running. `tsc`, `eslint` and a
  full `next build` are clean, but no request has gone to the backend. To check
  once it's up: a status change and bulk change (including the all-or-nothing
  400), delete on a fresh vs. a scored student, each offboard (especially that
  `is_active` goes false for a single-persona member), the Former parents tab,
  and that Edit Admission no longer sends status.

**Seat usage on Subscription (2026-10-11).** Capacity now reads "350 / 500
seats used" with a bar: amber from 90%, red when full, and the refusal stated
outright. The capacity dialog shows the in-use count and blocks values below it
before the server's 400. The backend's count (`_get_student_count`: active +
suspended, terminal excluded) is only exposed on the platform financials route,
so `getSeatUsage` rebuilds it from two `page_size=1` directory counts over the
same queryset. That needs `view_students`; without it the page shows capacity
alone, as before. Keyed under `["students"]` so every add, import, status
change or delete refreshes it. **Backend ask:** a `student_count` on the school
detail (it's already computed for financials) would replace the two requests.
Not verified live (Docker down); `tsc` + `eslint` clean.

**Teacher profile update + student names on the profile PATCH (2026-10-13).**
Backend `development` `2e221e5`. Handoff:
`SchoolOS-backend/docs/teacher-profile-update-frontend-handoff.md`.
- **`students/:id/update-name/` is gone.** `EditNameDialog` now sends
  `first_name`/`last_name` on the ordinary `PATCH /students/:id/`, so it
  follows that route's gate: `useCanEditStudent` (edit_students admin OR any
  teacher). A teacher sees "Correct name" now. `student_profile.name_updated`
  is no longer emitted (renames are a `student_profile.updated` diff), but it
  stays catalogued for older rows.
- **`PATCH /teachers/:id/`**, one call for User fields (name, phone, photo)
  and staff-record fields (employee ID, qualification, specialization, type).
  `EditTeacherDialog` serves both callers: **admin** mode on `/staff/:id`
  (edit_staff, everything) and **self** mode on `/profile`. A teacher can't
  open `/staff/:id` (GET needs view_staff), so self-edit lives on `/profile`
  (name and phone only). `toTeacherPayload` sends only changed keys, and in
  self mode never a staff-record key, because one would 403 the whole request.
- **Teacher photos** are `User.photo_key` via the same PATCH. That's the first
  write path for user photos, so the `user-photos` upload prefix is enabled
  (it was held back to avoid orphaned uploads). `EditTeacherPhotoDialog` is
  the avatar-as-control, on `/staff/:id` and on `/profile`. Removing a photo
  sends `""` (the serializer allows blank, not null).
- **teacher_type guards** (can't go form-only while teaching subjects, or
  subject-only while leading a class; `both` always allowed) are previewed in
  the dialog as a warning, **not** a disabled Save. The detail's `class_arms`
  is active-only like the server's check, but the assignments list includes
  retired arms, which the server ignores, so a hard block could be wrong. The
  server's 400 is the final word and is toasted verbatim.
- `teacher_profile.updated` catalogued under a new **Teacher records**
  category. Audit catalog: 98/98, zero drift.
- Not verified live (Docker down). `tsc`, `eslint`, `next build` are clean.

**Platform overview rebuilt (2026-10-14).** `/platform` went from three tiles
plus "needs attention" to a real picture of the business, using **only
existing routes**:
- **Headline:** schools (with subscribed / trial / expired split), students
  (with licensed seats), teachers (plus school admins), parents, and reach
  (states and cities). The projected term revenue moved to a smaller figure
  in the header.
- **Cards:** Needs attention (unchanged logic, its own component) · Schools
  (biggest first, seats used vs capacity) · Demo requests by stage, with "new"
  emphasised · Reach by state (ranked, one bar scale) · Platform mix (access
  split, levels served).
- **Sources:** `buildPlatformReach` derives students, capacity, states,
  cities, access and levels from the one financials payload. Teachers,
  parents, admins and the four demo stages are `page_size=1` list counts
  (`platform-stats-api.ts`), all `is_active=true`. Each count is `null` on
  failure, never 0, because they're separate platform permissions and "no
  access" must not read as "nobody". Cities are de-duplicated per state,
  case- and space-insensitively.
- **Students = sum of `student_count`** (enrolled + suspended). Students who
  have left aren't in it.
- **Backend asks, none blocking:** (1) a single platform stats endpoint
  would replace the seven count requests and could add per-school teacher
  counts, which today would mean one request per school. (2) **Usage**:
  logins, registers marked and scores entered per week. That's the real
  "are schools actually using it" signal, and nothing records it in a
  queryable form today. (3) Expiry dates on the financials rows, so
  "expiring soon" works without a detail request per school.
- Not verified live (Docker down). The aggregation was run against sample
  rows; `tsc`, `eslint`, `build` clean.

**Phone bottom bar for parents and teachers (2026-10-14).** Below `lg` (the
same breakpoint where the sidebar becomes a drawer), parents get Home ·
Results · Fees · Notices · More, and teachers get Home · Register · Scores ·
Classes · More. A parent's Attendance and Child profile live under More.
**Extended the same day to students and admins.** Students get Home ·
Results · Fees · Notices · More. Admins get a **priority list**: Students,
Fees, Review, Notices. `useMobileTabs` drops tabs the role can't open, keeps
the first `MAX_LINK_TABS` (4), then adds More. A full role gets Students ·
Fees · Review, a fees-only role gets Fees · Review · Notices, and a roleless
admin gets Review · Notices (no gap, no tab that 403s). Checked against
`getNavGroupsForPersonas` for each role shape, and live as FGC's Owner and a
real student. While `/me` loads, permissions are unknown and all tabs count
as allowed (same as the sidebar), so a restricted role's bar settles once.
The order came from "what admins do on a phone": look-ups and approvals,
not setup. Revisit it with what training shows they actually open.
- **No hamburger for bar users.** When the bar has a More tab, `AppTopbar`
  (`hasMoreTab`) drops the ☰ below `lg`, since two buttons opening one drawer
  read as two menus. The freed space shows the **school's logo and name**
  instead of the page title, which the page's own h1 repeats directly below.
  The phone version is deliberately not a heading. At `lg`+ the topbar is
  unchanged (page title, sidebar alongside).
- **Config** is `data/nav/mobile-tabs.ts`: hrefs plus short labels.
  `useMobileTabs` resolves them against the live nav groups, borrowing each
  item's icon. A tab whose route isn't in the persona's nav is dropped, so the
  bar can't offer a screen `RouteAccessGuard` would refuse.
- **"More"** opens the existing drawer. Its open state moved from `AppTopbar`
  into `DashboardShell` so the hamburger and More share it. More is the
  active tab whenever the route isn't one of the others (e.g. Broadsheet).
- **Active tab** uses `--primary`, i.e. the school's own colour, plus a short
  top indicator, since colour alone is weak on a dim phone. Active matching
  reuses `isNavActive`, so Scores (`/results`) doesn't light up on
  `/results/broadsheet`.
- **Hidden while typing** (`useTypingOnPhone`, focusin/focusout): on Android
  the keyboard shrinks the viewport and a fixed bar rides up over the score
  sheet. Moving field to field doesn't flash it back.
- **Room for it:** `main` gets `pb-24` below `lg` when a bar exists. The bar
  sets `--mobile-tab-bar-h` on `<html>` while visible, and the Toaster's
  `mobileOffset` adds it, so toasts sit above the bar. It carries its own
  `env(safe-area-inset-bottom)` for the iOS home indicator.
- **Verified live** against the real backend (`fgc`, a real parent and
  teacher, tokens minted in the shell and passed through `/auth-handoff`),
  headless Chrome at 390×844: tabs, active state, More on a non-tab route,
  absent at 1280 wide, hide/restore around text fields, toast offset. The
  round "N" over the first tab in dev screenshots is Next's dev indicator,
  not in production.

### Mobile overflow sweep (2026-10-14)
Reported: the dashboard's Recent activity / Recent announcements cards ran
off the side on a phone, and My Classes' "Enter scores" poked out of the card
on mid-size laptops.
- **Root cause (home cards):** `grid gap-4 lg:grid-cols-2` had no base
  columns (see Hard conventions). Fixed there and in **47 other grids**, each
  verified to differ only by the inserted `grid-cols-1`. `app/(auth)/layout.tsx`
  is left alone because it only becomes a grid at `lg`.
- **Announcements card** keeps a one-line truncated title + body preview
  (decided: enough to recognise a notice, and the full text is one tap away).
  **Activity entries** clamp to 2 lines and break anywhere, so an email in the
  sentence wraps rather than widening the list.
- **My Classes:** the CTA row wraps (`flex-wrap`, buttons `flex-1 basis-32`).
  In the 3-column layout at ~1024–1280px, each card is ~230px, which is too
  narrow for both buttons side by side. No `min-w-0` on the buttons: it would
  let the label overflow the button instead.
- **Also caught by the sweep:** audit-log date filters (label|input grid below
  `sm`), the student's own `/profile` header + Account card (synthetic email;
  `DetailField` now wraps long values everywhere).
- **How it was checked:** a headless-Chrome crawl of every built nav route
  (plus detail pages) for admin, teacher, parent and student at
  360/390/1024/1180px. It flags elements past the content column, elements
  spilling out of a bordered card, and page-level horizontal scroll. Content
  inside scroll containers (wide tables) is skipped on purpose.

### Scratch cards, phase 1 (2026-10-18, backend e666bd4…67c6595)
A school buys result-check cards from SchoolOS through Paystack and gives one
to each family. Parents check results without an account. This is platform
revenue, not a school fee. Contract: backend
`docs/scratch-cards-frontend-handoff.md`. Code: `features/scratch-cards/`,
endpoints in `lib/api/endpoints/scratch-cards.ts`.
- **`/scratch-cards`** (Finance nav, `manage_scratch_cards`):
  - buy form: session plus quantity, with the total quoted live from
    `GET /card-purchases/price/`. No price is sent; the server snapshots it.
    Then off to Paystack via `goToPayment` (stubbable; jsdom can't spy on
    `location`).
  - Card stock: All, In stock, Used or Locked; "Replaced" shows only under All,
    since there's no server filter. (Regenerate was removed by the backend on
    2026-10-25; see "Replace" below.)
  - Purchases history.
- **`/scratch-cards/payment-complete`** is Paystack's return. **The backend's
  `FRONTEND_SCRATCH_CARD_REDIRECT_URL` should be exactly this path** (it was
  empty in the local `.env`). The hosted dev backend had it set to
  `/settings/scratch-cards/redirect`, which 404'd a real payment on
  2026-10-18. That path is now an alias
  (`app/(dashboard)/settings/scratch-cards/redirect`) that server-redirects
  here with Paystack's query intact, so either value works. Inside the
  streaming dashboard layout, Next sends that redirect as a 200 carrying a
  `NEXT_REDIRECT` instruction rather than a 307; checked on a production build. It passes Paystack's query through to
  `/card-purchases/redirect/`; only `verification_api_verified` decides the
  outcome (paid, failed or pending, with "Check again"). It then reveals the
  PINs **once**: a ref guard survives StrictMode's double effect, which matters
  because a second reveal returns `[]` and would blank an unsaved sheet. An
  empty reveal explains itself and points at Regenerate. In local DEBUG the
  backend skips this page and lands on the API's JSON instead.
- **PIN handling:**
  - PINs live in component state only.
  - Reveal and regenerate are mutations with `networkMode: "always"` and
    `gcTime: 0`. They never pause, and only paused mutations are persisted.
  - No `scratch-cards` key is in the query-persistence allowlist.
  - `PinsSheet` warns on leaving until the PINs are downloaded (CSV through the
    shared `lib/text/csv-cell.ts` formula escaping) or printed. Printing opens
    its own window of cut-out slips; a blocked popup falls back to a toast
    pointing at the CSV.
- **`/check-result`** (marketing group, public, works on any host):
  - serial first, then `GET /scratch-cards-check/periods/?serial=` for that
    card's terms; then term, admission number and PIN, POSTed to `verify/`
    (the PIN is never in a URL).
  - The result renders through the shared `ReportCardBody`, with a PDF
    download.
  - Errors show inline, and nothing retries, because every wrong attempt
    counts toward the five-strike lock.
  - The check endpoints and the payment return are on client.ts's
    `PUBLIC_RULES`, so a stale stored token can't 401 them (tested).
- **Rework (2026-10-19), after the user found both screens wanting:**
  - **Regenerate bug.** The dialog lived inside the card's table row. The
    refetch after a regenerate turned that row "Replaced", which renders no
    dialog, so the new PIN vanished the instant it arrived.
    `RegenerateCardDialog` is now controlled by `CardsTable` (the
    `replacing` state), outside the rows. Regression test:
    `cards-table.test.tsx`, which failed before the fix. The issued PIN is
    shown large, with Copy and Download, and the dialog says it is the only
    time it's shown.
  - **`/check-result` redesigned.**
    - Layout: two columns on desktop (heading and help on the left, form on
      the right). On a phone, the form comes straight after the heading.
    - A card picture shows where the serial and PIN are, plus three short
      facts and a step indicator.
    - The serial auto-formats to `XXXX-XXXX-XX` (`formatSerialInput`; the
      backend generates 10 of A–Z0–9). The PIN accepts 10 digits only and has
      a show/hide toggle.
    - Terms are radio buttons. An incomplete serial is caught before any
      lookup.
    - The result shows the school's own branded report card (POST
      `verify/preview/` into a `sandbox=""` iframe through
      `fitReportCardPreview`), falling back to `ReportCardBody` if that
      fails. "Another term" reuses the card details.
    - Screenshotted at 390 and 1280px with mocked API responses: no
      horizontal overflow.
  - **Named "Result Cards" in the UI** (nav, page titles, Roles group,
    platform revenue, PDF and print titles). Briefly "Result PINs", which
    clashed with the page's own unit: every card *has* a PIN, so "PIN" can't
    also be the thing bought. A card = one serial + one PIN, printed or texted,
    like a recharge card. "Scratch card" was dropped because there's nothing to
    scratch once PINs go out by SMS; it was never released, so no old label is
    bridged. Code names (`features/scratch-cards`, `/scratch-cards` routes,
    `manage_scratch_cards`) are unchanged, to match the backend.
  - **Phone layout (2026-10-20).** At 390px, Card stock's six-column table was
    ~710px in a 356px box: the student column wrapped a few letters per line,
    rows were tall and mostly empty, and Regenerate was off-screen. Below `sm`
    both tabs now render compact lists: `CardsList` in `cards-views.tsx`
    (serial + status, then student or "Not used yet" and the last use, with
    Regenerate in view), and Purchases inline. The tables are unchanged from
    `sm` up. jsdom applies no CSS, so tests see both views and scope to
    `getByRole("table")` / `getByRole("list")`.
  - **Buy form loading vs empty:** it used to say "this school has none yet"
    while sessions were still loading or had failed. Now it shows loading and
    error states, and "none" only means none.
  - **Local screenshots must run on port 3002**: the backend's CORS allows
    only `localhost:3002`. On 3010 every API call fails after its preflight,
    which is how the loading-vs-empty bug above was found.
  - **The cost is stated before checkout:** the page heading reads "Cards are
    bought from SchoolOS at ₦X each, paid through Paystack", with the price
    from `/card-purchases/price/`. The nav description and the empty Card
    stock state say the same.
  - **PDF slips are the main download.** The backend only returns
    serial/PIN JSON, so every format is built here. `buildPinsPdf`
    (`lib/pins-pdf.ts`, jsPDF 4.2.1, **lazy-imported** so it isn't in any page
    bundle) draws ten cut-out slips per A4 page (`lib/slip-layout.ts`, a pure
    and tested layout), using only the built-in fonts so nothing is fetched.
    Buttons: **Download PDF** (primary), Print slips, then CSV as a small
    secondary option. Regenerate's "Download slip" makes the same one-slip
    PDF. Slip text comes from `useSlipDetails` (school name, session, apex
    `/check-result`). Checked by rendering a 12-card sample in Chrome:
    2 pages, slips inside the margins, leading zeros kept.
  - **School logo on slips** (no school colours: most slips get printed in
    black and white, and the PIN has to stay sharp).
    - PDF: `loadLogo` fetches the presigned logo once per download, redraws it
      to PNG on a canvas, and jsPDF embeds it once under one alias for every
      slip (tested: one image object across 11 slips). It sits top-right in a
      12mm box, proportions kept, with the school name narrowed beside it.
    - Print view: a plain `<img>`, which needs no CORS, removes itself if
      broken, and printing waits up to 3s for it to load.
    - Both are optional: an expired link, a fetch error or a 5s timeout just
      means no logo.
    - **Unverified: S3 CORS for GET.** The PDF has to *read* the logo's
      pixels, so the bucket must allow GET from school origins. Uploads (POST)
      already work from the browser. No local school had a logo to test with.
      If the logo shows in "Print slips" but not in the PDF, add GET to the
      bucket's CORS rule.
  - **`testTimeout` is 15s** (vitest.config): the form tests type whole
    serials and PINs key by key, and one crossed the 5s default under a full
    parallel run with nothing wrong.
  - **`renderWithClient` now uses RTL's `wrapper`,** so `rerender()` keeps the
    QueryClient (it used to drop it).
- **Platform:** the financials types gained `scratch_card_revenue`, `_sold` and
  `_activated`, plus `scratch_card_revenue_total`. The Revenue page has a
  separate "Scratch cards" section, labelled collected (unlike the
  projection), and the overview shows the collected total beside it.
- **Roles:** `manage_scratch_cards` is grouped as "Scratch cards" in the
  permission checklist. Owner roles get it automatically on `migrate`
  (backend signal).
- **Verified:** 18 tests, with the reveal-once guard and the public-token rule
  checked by breaking them. A live read-only contract check (price, lists,
  unknown serial, unknown reference) passed. **Not verified:** a real Paystack
  checkout. That needs the redirect env var, a test-mode key, and a school
  whose trial hasn't expired (local FGC's has).
- **Phase 2 shipped on the backend 2026-10-25** (fc06f64, new `payments` and
  `messaging` apps): wallet + SMS credits, guardian contacts, issuance to named
  students, the stuck-SMS queue, assignment history. Contract:
  `docs/wallet-sms-issuance-frontend-handoff.md`. Frontend progress below.

### Result Cards phase 2, step 1: Regenerate → Replace (2026-11-09)
The backend **deleted** `POST scratch-cards/{id}/regenerate/`, so Card stock's
button was calling a dead route. Replaced with `POST scratch-cards/{id}/replace/`
`{reason: lost|never_arrived|resend, channel: print|sms, idempotency_key}` →
`{batch, pins, created}`.
- **Replace only works on an issued card** (an active `CardAssignment`). Cards
  handed out anonymously from a purchase reveal have none, and the server refuses
  them ("no active issuance"). `ScratchCard` rows don't say which kind a card is,
  so `ReplaceCardDialog` fetches `GET card-assignments/?card=` on open (only the
  `superseded_at: null` row counts) and explains instead of offering the form.
- **Idempotency:** `newIdempotencyKey()` (`lib/api/idempotency-key.ts`), one per
  dialog opening (the dialog is keyed by card id), reused on every retry (tested
  by breaking it). It falls back from `crypto.randomUUID` to `getRandomValues`
  because plain-http `lvh.me` isn't a secure context. Use it for issuance
  commit and resolve too.
- **A 409** is a replayed print whose PINs were in a lost response:
  `isConflictError()` → the dialog says so, with no retry. Other errors toast.
- Print shows the PIN once (`IssuedPinPanel`, split from the old dialog). SMS
  says the PIN goes only to the phone. A texted card switched to print warns that
  the text isn't refunded.
- "Unused" filter → **"In stock"** = server `?unused=true` (not revoked, locked,
  bound or on an active assignment). The pill for an unbound card is now
  **"Not used yet"**, because an issued card that hasn't been checked yet is in that state too.
- Copy in `PinsSheet` and the payment-return page no longer says "use Regenerate".
- **Not verified live** (backend wasn't running). Needs the new migrations, and
  a card issued through issuance before Replace can be clicked through.
- **Backend hazard to raise:** issuance *rotates* whatever stock card it takes
  (new serial and PIN, old one revoked), and `_stock` counts an anonymously
  revealed, not-yet-checked card as stock. So issuing after an anonymous handout
  can kill slips families already hold. Ask for revealed cards to be excluded
  from stock (or flagged).
- **Pre-existing, unrelated:** `bulk-import-panel.test.tsx` fails 4/4 with the
  scratch-card changes stashed too (MSW handler-lookup assertion).
- The stock-rotation hazard was raised with the backend developer on 2026-11-09,
  and **fixed the same day (backend b87df1a)**:
  - A reveal that returns cards stamps `pins_revealed_at` on the purchase
    (also on each card in `GET /scratch-cards/`), and those cards leave
    `unused=true` and issuance stock. They still verify until bound or locked.
  - An empty reveal doesn't stamp, so cards whose PINs were missed stay stock
    (the payment-return page's wording is still true).
  - **Purchases revealed before the field existed stay unstamped**, and
    issuance can still take them.
  - Frontend: `whyNotReplaceable()` (tested) gives the replace dialog the right
    reason. It had been telling a printed slip it was "in stock". Card stock
    shows a quiet **"Printed slip"** tag. Migration `scratch_cards.0004` was
    applied locally on 2026-11-09.

### Result Cards phase 2, step 2: SMS Wallet (2026-11-09)
`/settings/payments` (was the "Payment Integrations" placeholder, which
promised online fee collection that has no backend) is now **SMS Wallet**,
gated on `manage_wallet`. Code: `features/wallet/`, endpoints in
`lib/api/endpoints/wallet.ts`. Owner roles get `manage_wallet` on `migrate`;
the Roles editor groups it as "SMS wallet".
- **Balance** card plus **Buy credits** form: credits in, naira quoted from the live
  `credit_price`; bounds (`min/max_topup_credits`) come from `GET /wallet/`,
  so the zod schema is built per render. Presets 100/500/1,000/5,000, filtered
  to the bounds. The body is `{credits, gateway: "paystack"}` only, never an
  amount. The ₦100 minimum charge is a server constant the API doesn't expose,
  so its 400 is toasted as written.
- **Activity** (ledger) filtered on the server by `?type=`, labelled in the
  school's words by `describeTransaction` (reference prefixes:
  `debit:issuance:` → "Result card PINs texted"; refund notes' message uuids
  are hidden; adjustments show the platform admin's reason). **Top-ups** list
  with status; a pending row gets **"Check with Paystack"**, which calls the
  same `topups/redirect/?reference=` verify and credits a paid one whose tab was
  closed before Paystack redirected.
- **`/settings/payments/topup-complete`** is Paystack's return. **The backend's
  `FRONTEND_WALLET_REDIRECT_URL` must be exactly this path.** Outcome is the
  top-up's `status` (successful/failed/pending, with "Check again"), per the
  handoff. The return route is in `PUBLIC_RULES` (tested: no token is sent). The
  balance shown afterwards is fetched only once the credit has landed: read
  alongside the confirm, it showed the pre-credit balance as "now" (tested,
  and the test was checked by reintroducing the bug).
- `goToPayment` moved to `src/lib/go-to-payment.ts` (shared by cards and wallet).
- `refreshWallet` invalidates summary, top-ups and ledger but not the whole
  `["wallet"]` key, which would re-run the return-page confirm.
- **Verified live 2026-11-09** (Graceland's owner, the only local school with
  active access; owners had `manage_wallet` after migrate):
  - Every wallet response shape matches `types.ts`, and a bad `?type=` is a 400.
  - Bounds errors come back as written.
  - A test-mode top-up (`sk_test`) returned a `payment_link`.
  - The return route answers without auth and accepts `trxref`.
  - Screenshots at 390 and 1280px (puppeteer-core plus local Chrome, token
    injected into `schoolos-auth`) of the wallet, both tabs and the return page:
    no overflow, no console errors, no failed calls.
- **Live finding: "failed" means "not paid".** Paystack's verify reports an
  unpaid or abandoned checkout as `false`, so re-checking one that's still open
  marks it `failed` at once; the handoff's "pending" barely occurs. It's not
  final: `_confirm` re-verifies anything not yet successful. So the list says
  **"Not paid"**, and "Check with Paystack" is offered on every uncredited row.
  The return page and the toast say "no completed payment" rather than "failed".
- References use `whitespace-nowrap`: `break-all` split one mid-word, which is
  easy to misread to support.
- **Not verified:** a completed Paystack test payment (crediting), and the Replace
  dialog. No local school has any cards or assignments.
- **Backend `.env` now needs `FRONTEND_WALLET_REDIRECT_URL`.** It has no default,
  so `school_os_web` exits on boot without it (hit 2026-11-09). Set it to
  `/settings/payments/topup-complete`, and set `FRONTEND_SCRATCH_CARD_REDIRECT_URL`
  to `/scratch-cards/payment-complete` while you're there.
- **Dev-server gotcha:** after a `npm run build`, the dev server 404'd *every*
  `/settings/*` route (Next's own fallback, not the app's) until `.next/dev` was
  deleted and dev restarted. Not a routing bug.

### Flutterwave alongside Paystack (2026-11-12)
Backend 73524ab registered `FlutterwaveGateway`, so both checkouts (result
cards, SMS top-ups) now take `gateway: "paystack" | "flutterwave"`. **This
supersedes the "Paystack only" notes above.**
- **One source of truth:** `lib/payments/gateways.ts` holds the type, labels,
  `gatewayLabel()` and `returnReference()`; `components/shared/gateway-picker.tsx`
  is the "Pay with" radio pair on both forms (default Paystack).
- **Returns differ by gateway.** The backend's callback URL already carries
  `?gateway=…`. Paystack appends `reference` + `trxref`; Flutterwave appends
  `tx_ref`, `status` (`successful`/`cancelled`/`failed`) and `transaction_id`.
  Both verify routes read `reference` or `tx_ref`, plus `status`. The wallet
  return used to send `reference` only; it now forwards `status` too. A
  Flutterwave `status=successful` is **not** proof: only the verify response
  decides, same as before.
- **Copy names the gateway actually used:** the row's `gateway` once loaded,
  else the URL's `?gateway=`, else "the payment provider". The wallet ledger
  row has no gateway field, so a top-up there reads "Payment ref …".
- Purchases and top-ups rows show their gateway before the reference;
  "Check with Paystack" became "Check with <that row's gateway>".
- **Verified:** the running backend has `FLUTTERWAVE_SECRET_KEY`,
  `FLUTTERWAVE_SIGNATURE` and base URL set, and the factory resolves it.
  **Not verified:** a real Flutterwave checkout end to end, and its webhook,
  which posts to `/api/webhooks/flutterwave/` (payments/urls.py) and must be set in the
  Flutterwave dashboard with the same secret hash.

### Result Cards phase 2, step 3: Parent numbers (2026-11-09)
A **"Parent numbers"** tab on `/scratch-cards` (same `manage_scratch_cards`
gate). Code: `features/guardian-contacts/`, endpoints in
`lib/api/endpoints/messaging.ts`. Contract: handoff §4 and `messaging/services.py`
`ContactService`.
- List with server-side `?search=` (admission no., student or parent name,
  phone). The server orders by main number first, then parent name, with no
  ordering param, so search is how a student is found. Each row has Make main,
  Edit and Remove (`ConfirmDeleteDialog`).
- **The page says the fallback out loud:** a student with no number here is
  texted at a linked parent account's phone (`ContactService.resolve`). Removing
  a main number does **not** promote another (the server just deletes it), and
  the confirm says so.
- `ContactFormDialog` handles add (pick a student via `PersonSearchSelect`, or
  `student` pre-set, which issuance's inline "add number" will reuse) and edit
  (student fixed; the server refuses moves).
  - Edit PATCHes only changed keys.
  - The main number's flag is shown as text, not a disabled checkbox:
    react-hook-form reads a disabled input as `undefined`.
- **Phones:** `lib/phone.ts`.
  - `toE164` is what we send (`+234…`), because the serializer's
    `PhoneNumberField` parses before the service's normaliser.
  - `looksLikeNigerianMobile` checks shape only (10 national digits starting
    7/8/9), deliberately looser than the server, so it can never block a valid
    number.
  - `formatNigerianPhone` displays `0803 123 4567`.
- **CSV import** (`ContactsImportDialog`): Check (preview) → Import (the same file
  again) → done; template download; skipped rows reuse
  `BulkImportSkippedTable`. It warns that **import adds, never replaces**:
  importing a file twice gives each student a duplicate number (made main).
  Worth a backend ask (upsert by student and phone).
- **Bug caught by its own test:** the import first posted `FormData` without
  the multipart header. Under the client's JSON default, axios JSON-stringifies
  FormData, so the File arrives as `{}`. Fixed as `postCsv` with
  `Content-Type: multipart/form-data`. The test was re-checked by removing the
  header.
- **The 4 long-failing `bulk-import-panel` tests are fixed (test-only).** The
  cause was `request.formData()` in the MSW handler: undici's parser trips an
  internal assertion on a jsdom-built multipart body, even though the body is
  correct (probed). New helper `src/test/multipart.ts` `uploadedFileName()`
  reads the file name from the raw text. Use it, never `formData()`, in MSW
  upload handlers. Full suite: 217/217.
- **Live:**
  - Reads checked on FGC (list, `?student=`).
  - An expired-trial write returns the "trial period has ended" detail, which
    the form toasts.
  - Screenshots at 390 and 1280px of the tab, the add dialog and the import
    dialog: no overflow, no errors.
  - **Writes not verified live:** Graceland (active) has no students, and FGC
    (has students) can't write.

### Result Cards phase 2, step 4: Issue cards, Sent, and the stuck-SMS queue (2026-11-09)
Handoff §5–6. Result Cards now has an **"Issue cards"** banner and tabs **Card
stock · Sent · Parent numbers · Purchases**.
- **`/scratch-cards/issue`** (`components/issue/`): pick a session, who
  (class · arm · chosen students · whole school) and how (text or print named
  slips), then **Check** (preview) → **Issue** (commit).
  - Preview runs on request only, never on input changes: preview and commit
    are throttled to 30/minute per school. Editing the form drops a stale preview.
  - `issuanceVerdict()` (tested) decides the commit button and explains every
    blocker with numbers: stock and credit shortfalls, nobody eligible, and the
    **selection rule**. A hand-picked selection with anyone skipped is blocked
    even when the server says `can_commit`, because the server only refuses
    that at commit. The batch cap isn't sent, so an otherwise unexplained "no"
    is reported as the cap. Buy and top-up links are gated by `useCanAccess`
    (the wallet has its own permission).
  - Buckets: who gets a card, then each skip reason. "No number" and "Can't be
    texted" rows have an inline **Add number** (`ContactFormDialog` with the
    student preset), which re-checks afterwards. Only `phone_masked` is shown,
    even though preview rows also carry the full `phone`.
  - **Idempotency (`useIssueFlow`):** one key per issuance fingerprint (session,
    channel, scope, sorted ids), kept across re-checks and commit retries, and
    replaced when the request changes (the server rejects a key reused for a
    different issuance). Both directions are tested, and each test was checked
    by breaking it. A 409 means the print was already processed and its PINs
    are gone; the screen sends the admin to Replace. `useCommitIssuance` has
    `gcTime: 0` and `networkMode: "always"` (it returns PINs).
  - **Named slips:** `CardPin.student` is optional. PDF and print slips show
    "For {name} ({adm})", the CSV adds `admission_number,student_name`,
    `PinsSheet` adds a Student column with Replace-appropriate wording.
    Replace's reprint uses it too (`toCardPin`).
- **Sent tab:** `BatchesList` (counts only), plus `/scratch-cards/batches/[id]`
  (`BatchDetailPage`): every recipient with a delivery pill and the mismatch
  flag. It **polls the detail every 5s only while any text is pending or
  sending** (`batchInFlight`, tested).
- **`AttentionQueue`** (top of Sent, hidden when empty): "Not confirmed"
  (`unknown`) and failed-and-unrefunded texts, with **Send again** and **Mark
  failed and refund**. Keys are stable per message and action while the page
  is open. The message body names the student; it's the only link back to who
  a text was for (`OutboundMessage` has no student field).
- **Resend gap, raised and fixed (backend 1a0ab0b, 2026-11-10):**
  - A resend now moves the original message to the new status **`resolved`**
    ("Sent again" in `MESSAGE_STATUS_META`), so it leaves the queue on refetch.
  - The same key replays; a new key is refused ("This message was already
    resent."). The frontend's session-only hiding was removed.
  - `OutboundMessage.student` (`{id, name, admission_number}` or null) now
    names who a text was for. The queue uses it, never the body, which is
    **empty until the worker sends** (tested with an empty body).
  - Failed-and-refunded still counts as decided (`needsDecision`).
  - Migration `messaging.0002` is applied on the next container start.
- **Live (2026-11-09):** a whole-school preview against Graceland returned
  real numbers (0 eligible, 0 stock, 0 credits), with the blocker shown and
  commit disabled. Screenshots at 390 and 1280px of Result Cards, the issue
  form and the preview: no overflow or errors. **Not verified live:** a real
  commit, batch status, the queue. No local school has both active access
  and students, or any cards.

### Result Cards redesigned around one job (2026-11-11)
The old page was organised around how the system works (buy form on top,
tabs for card stock, sends, numbers, purchases), and both the user and the
backend developer found it confusing. Rebuilt around what an owner asks:
*have my parents got their cards, and who's still waiting?* Clickable mockup
agreed first: https://claude.ai/artifact/EgGd3yog8M2KDQEvVXjm5J
- **Data: two requests, no per-student lookups.**
  - `useCardOverview(session)` runs ONE whole-school SMS issuance preview
    (writes nothing), and `buildCardOverview` (tested) turns its buckets
    into counts plus a per-student list: `already_has_card` → has a card,
    `eligible` → waiting and textable, `no_number`/`invalid_number` → needs a
    number. `not_enrolled`/`not_found` are left out.
  - It's a POST counting against the issuance throttle, so no
    refetch-on-focus. It refreshes on mount, after a send, and after a number
    is added.
  - `useCheckedCount` = bound cards this session ("parents who checked
    results").
  - Anonymous printed slips aren't tied to students, so those families
    still count as waiting; that's what the server knows.
- **Page, top to bottom:**
  - `AttentionQueue`;
  - `ProgressCard` ("N of M students have their card", bar, 4 stats, **Send
    cards to the N waiting**);
  - `ReadinessList` (cards vs needed, missing numbers, credits vs needed,
    each with its fix; hidden when nobody is waiting);
  - `StudentCardList` (one row per student; chips Waiting / Need a number /
    Have a card / All; client-side search over the one snapshot; 50 at a
    time with "Show more"). Row actions: **Send card** (one student),
    **Add number** (`ContactFormDialog`, then the overview refreshes),
    **Card details** (→ `/students/:id`, which has the history and Replace);
  - **Records** tabs: Past sends, Parent numbers, Every card, Purchases.
  - Buying moved into `BuyCardsDialog`. The session picker has no "All
    sessions" (`useSessionFilter(…, { allowAll: false })`).
- **The issue page takes a pre-fill** (`IssuePrefill`, read from
  `?scope=school|student=…&session=…&check=1` by the route) and checks once by
  itself (a ref guard survives StrictMode). It never sends without the final
  button. Tested both ways.
- An overview that can't load (e.g. an expired trial: the preview is a POST)
  shows the server's own sentence.
- **Live (FGC, active):** 0 of 4 with a card, 4 waiting, 2 need a number; the
  waiting rows show "Will be texted to Gesi Suku" (the parent-account
  fallback); all three readiness checks amber (0 cards, 2 numbers, 0
  credits). Screenshots at 390 and 1280px: no overflow or errors. On phones,
  pill and action share a line.

### Result Cards follow-ups: Records page, Buy button, Replace from the student (2026-11-11)
- **Records moved to its own page,** `/scratch-cards/records` (`RecordsPage`;
  `?tab=sends|numbers|cards|purchases`), opened from a **Records** button in the
  header. Under the student list, filtering ("Need a number") pulled it up
  so it read as part of the list.
- **"Buy cards" is a filled button** at the header's right, with "N cards left"
  beside it. The stock comes from the overview's cached query, so no extra request.
- **Replace on a student's page:** the current card in `StudentCardHistory` has
  `ReplaceFromHistory`, which loads the card (`GET scratch-cards/{id}/`,
  new `CARD` endpoint) on the first click, then opens `ReplaceCardDialog`.
  The overview's "Card details" leads there, so that's where owners look for a
  lost card. Copy that said "Replace in Card stock" now points to the
  student's page. Tested.
- **Wording (from the hosted app):**
  - The overview button is just **"Send cards"**; "Still waiting" above it
    gives the count.
  - Card rows no longer say "No student yet". A card's `student` is who it
    got locked to at the first result check, so that sat above "Given to a
    student" as a contradiction. `cardWhereLine()` (tested) gives one line
    instead: "Used by {name} · {adm}" / "Given to a student · no results
    checked yet" / "Anonymous printed slip · no results checked yet" / "In
    stock · not given out yet" / "Replaced {date}".
  - The desktop column is "Where it is", plus "Last checked". `cardNotes` now
    only warns about wrong PIN tries.
- **Send page "back" goes where you came from** (`lib/batch-back-link.ts`,
  tested). Links into `/scratch-cards/batches/[id]` carry `?from=records` (→
  "← Records", Past sends tab) or `?from=student&student=…` (→ "← Back to
  the student"); anything else → "← Result cards". Build them with
  `batchHref()`. Checked live for both origins.
- **Gotcha, hit live:** a server route (`page.tsx`) must never import a
  non-component value (an array, a const) from a `"use client"` file. It gets
  a client-reference stub instead (`.find is not a function`), and the page
  throws. Unit tests render the component directly and can't catch it. Fix:
  keep such values in plain modules (`lib/record-tabs.ts`).

### Showing every field that means something (2026-11-11, backend developer's review)
The send page titled a replacement "Texted 1 card" although the response said
`"reason": "lost"`. A sweep of all result-card responses for unused,
meaningful fields:
- **Send page** (`BatchDetailPage`, `BatchAssignmentRow`):
  - `batchTitle` says "Texted 1 replacement card" when every assignment's
    `reason` ≠ issued.
  - `batchScopeName` names the class or arm from `scope_detail` (the list
    has none, so it stays generic there).
  - Each row: student linked to `/students/:intended_student`; serial; texted
    to whom, or printed; `REASON_LABEL` + `assigned_at`; a superseded row says
    "Replaced on {superseded_at}. This serial no longer works", with a
    Replaced pill; delivery pill; mismatch.
- **Student card history:** the shared `REASON_LABEL`, a "Replaced on…" line,
  a "View send" link (`issuance_batch`), and a tint instead of `opacity-60`
  (dimmed small grey text failed contrast).
- **Card stock** `cardNotes()`: "Given to a student, not used yet"
  (`active_assignment` and unbound: otherwise indistinguishable from stock);
  "N wrong PIN tries (locks at 5)" (`failed_attempts`, before the lock);
  "Replaced {revoked_at}".
- **Texts needing a decision:** `sent_at` ("Handed to the SMS provider…" or
  "Never handed…") and `attempts`.
- **Purchases:** `gateway_reference`, for support.
- Deliberately still unshown: ids, `gateway_response`, `is_fully_verified`
  (tracking only, per the handoff), `last_error` (provider internals;
  `failure_reason` is the readable one), `regenerated_from` (an id, not a
  serial).
- Tested: `assignment-labels.test.ts` (titles, scope names, notes); the
  student-history test checks the new lines.

### "It logs me out randomly": the multi-tab refresh race (fixed 2026-11-11)
Reported by the backend developer (who keeps several tabs open), never seen by
single-tab users.
- **Cause:** refresh tokens are single-use (`ROTATE_REFRESH_TOKENS` +
  `BLACKLIST_AFTER_ROTATION`; access 60 min, refresh 7 days).
  1. Tab A refreshes and saves the new pair to localStorage.
  2. Tab B, idle, still holds the spent pair **in memory**: zustand's persist
     never re-reads storage when another tab writes.
  3. On its next request tab B refreshes with a blacklisted token. Its old
     "did someone else win?" check read its own in-memory store, so it
     logged out, and `clearAuth()` wiped the shared storage too.
- **Fix** (`lib/api/token-refresh.ts`, `lib/auth/persisted-tokens.ts`):
  - `syncAuthAcrossTabs()` rehydrates the store on the `storage` event, so a
    sign-out in one tab signs the others out too.
  - Before refreshing, adopt a newer pair from storage.
  - Refreshes are serialised across tabs with a Web Lock (secure contexts
    only; plain-http `lvh.me` goes without).
  - After a refusal, **re-check storage, not memory**, before logging out.
  - A 401 on a request sent with an access token this tab has since replaced
    is just retried with the current one.
- **Tests** (`token-refresh.test.ts`, 6): lost race adopts the winner, a
  pre-refreshed pair needs no server call, a really-dead session still logs
  out, single-tab refresh, unreachable server keeps the session, storage-event
  sync. With the old memory check put back, the two race tests fail.
- **Live, two real Chrome tabs against the real backend** (puppeteer, an
  access token minted to expire in 20s):
  - *Before (fix stashed):* tab A refresh 200, tab B refresh **401**, tab B
    sent to `/login`. Reproduced the report.
  - *After:* one refresh (tab A, 200); tab B navigated normally, already holding
    A's tokens via the storage sync.
  - Truly simultaneous refreshes with the same token both got 200 on the old
    code (the backend's check-then-blacklist isn't atomic), so the failure
    needs a **staggered** second refresh: the idle-tab case.

### Three fixes (2026-11-11)
- **Result Cards moved from Finance to Results**, right after Publish Results
  (`data/nav/results-group.ts`). Its daily job is getting results to parents,
  which follows publishing; buying is occasional. The route stays
  `/scratch-cards`, so Paystack's `/scratch-cards/payment-complete` return still
  resolves to it by prefix. Same `manage_scratch_cards` gate.
- **Replace only with an active assignment** (follow-up from the backend
  developer, same day). The printed-slip rule alone still showed Replace on
  plain stock (e.g. MWW5-4KLM-LD), because "Not used yet" covers both untouched
  stock and a card issued but not yet checked.
  - First fixed with per-row lookups, then replaced the same day by the
    backend's **`active_assignment`** flag on every card row (7ebd0d3, an
    `Exists` annotation; always false in stock). `canOfferReplace` =
    `active_assignment && not replaced && not a printed slip`. **No per-row
    requests**: the test serves no assignments handler, so any lookup fails it.
    The dialog still loads that one assignment when opened.
  - Tested with the three cases: issued (Replace), plain stock MWW5-4KLM-LD
    (none), printed slip (none).
- **Payment return no longer reveals the PINs automatically** (backend handoff
  change, 7ebd0d3).
  - Paid cards go **into stock by default**, a path that must never call
    reveal. `PaidPurchasePanel` leads with "Issue cards".
  - "Show the PINs now" is a second, explicit choice. Its confirm spells out the
    trade-off: no student recorded, out of stock (never issuable or
    replaceable), shown once, only within 15 minutes of payment. "Keep them in
    stock" backs out.
  - **Empty reveal:** the panel re-reads the purchase (`onRevealedEmpty` →
    confirm refetch, "Checking…" meanwhile) before choosing between "15
    minutes passed, still in stock" and "already shown as slips". A reveal
    whose response was lost leaves a stale copy saying unrevealed, and
    claiming "still in stock" then would be false. Tested, and the test was
    checked by removing the re-read.
  - The buy form's "come back here to see and save the PINs" now says the cards
    go into stock.
  - **Not seen live:** needs a real paid purchase (Paystack test checkout).
- **No Replace on a printed slip** (`canOfferReplace` in `cards-views.tsx`, tested).
  A card with `pins_revealed_at` has no assignment, so Replace could only open
  a dialog saying "can't". The "Printed slip" tag stays. "Not used yet" cards
  that aren't printed slips keep Replace, because they may be issued but
  unchecked.
- **PDF slips lost the school logo while Print kept it.** The cause, diagnosed:
  - `SchoolLogo` (sidebar and topbar) renders the same presigned URL as a plain
    `<img>`. S3 answers that with no `Access-Control-Allow-Origin` and no
    `Vary: Origin`, and Chrome caches it. `loadLogo`'s later CORS `fetch` reused
    the cached copy, failed CORS, and quietly fell back to no logo.
  - The bucket itself **does** allow GET from school origins: checked live with
    a preflight from `https://greenfield.myschoolos.io` and `localhost:3002`.
    This resolves the old "Unverified: S3 CORS for GET" note.
  - Fix: `fetch(..., { cache: "no-store" })`. A cache-busting query param
    would break the presigned signature.
  - Also: decoding now goes through an `<img>` instead of `createImageBitmap`,
    which can't decode SVG in Chrome, and the 5s limit now covers the decode
    too. Tested (`load-logo.test.ts`).
  - **Not reproduced end to end here:** no local school has a logo, and
    Greenfield Demo Academy is on another environment. Retest a PDF download
    there.

### Parent numbers: no duplicates, and parent-account phones shown (2026-11-11, backend 1cd3adf)
- **Duplicates fixed server-side:** a number is unique per student (migration
  `messaging.0003`, applied locally; it deleted existing duplicates, keeping
  the main number or else the oldest). Create/edit refuse with "This student
  already has this number." (toasted), and the CSV skips such rows on preview
  and commit. The import dialog's old "importing twice duplicates" warning now
  says the opposite.
- **Parent-account phones:** a student with no saved number is texted at a
  linked parent account's phone. Those numbers are now visible:
  - **Parent numbers tab:** a second, read-only section, `AccountPhonesList`,
    from `GET guardian-contacts/account-phones/` (one call, never `?student=`
    per student). It uses the same search (it matches student and parent name
    and admission no., **not phone**) and is hidden when empty. "Use a
    different number" opens `ContactFormDialog` with the student preset; once
    saved, the student leaves this list on refetch. Its query sits under
    `GUARDIAN_CONTACTS_KEY`, so every contact write refetches both lists.
  - **Student page:** `?student=` now returns `account_phone` next to
    `results` (`ContactsPage` type). With no saved number, the section names the
    parent and number the card will be texted to, or says plainly there's no
    number anywhere.
- Tested (panel, import, student section). **Live:** account-phones returned
  2 real FGC students; `?student=` returned `account_phone: null` where
  expected. Screenshots at 390 and 1280px; on phones the "Use a different
  number" button moved below the text, which it was squeezing.

### Audit log caught up with the new backend actions (2026-11-10)
A diff of `audit/enums.py` against `features/audit-logs/lib/actions/` found
**17 actions with no catalog entry**: all of scratch_cards, payments and
messaging, plus October's `attendance.cleared`. They had been rendering
through the generic fallback ("debited -12 credits (debit:issuance:<uuid>)")
and were missing from the action filter.
- New `actions/cards.ts` and `actions/wallet.ts`, `attendance.cleared` in
  `attendance.ts`. New categories: **Result cards** (Ticket), **SMS wallet**
  (Wallet), **Parent numbers** (Phone).
- Sentences were written against each call site's real `target_repr`. Card and
  purchase model reprs use **" — School"**, not " @ School", so
  `cleanTargetRepr` doesn't strip them, and the entries do it themselves
  (`beforeDash`). UUIDs and ledger references are never shown.
- `scratch_card.bound`, `scratch_card.locked` and some `wallet.refunded` rows
  have **no actor** (public checker or worker), so they render after "System".
  The catalog's old "every action has an actor" note no longer holds for these.
- Tested: `new-actions.test.ts` runs every action's real repr shape through
  `formatAuditEntry`, and checks the filter groups.
- **Re-run this diff whenever the backend adds an app.** The audit log has no
  catalog endpoint (see Real backend gaps), so nothing fails loudly when an
  action is added.

### Result Cards phase 2, review fixes from the backend developer (2026-11-10)
Six points; all addressed, and each list's params are tested (`list-filters.test.tsx`,
`wallet-lists.test.tsx`):
- **Session scoping.** `useSessionFilter` (`scratch-cards/components/session-filter.tsx`)
  starts on the current session (else the newest) and offers "All sessions".
  - Card stock sends `academic_session_id` with every view, so **In stock is
    `unused=true` + session**, the handoff's definition of issuable stock. A
    note appears if "All sessions" is picked with In stock.
  - Purchases send `academic_session_id`.
  - Sent sends **`academic_session`**: that list's `filterset_fields` name, not
    `_id`.
- **Purchases:** status (Paid / Not completed / Failed), session, From/To.
  `gateway` deliberately isn't offered (Paystack only). Rows show
  `card_count` ("40 cards · 43 incl. replacements") when replacements push it
  past `quantity`, plus "PINs printed" when `pins_revealed_at` is set. The table
  became a two-line list at every width.
- **Top-ups:** status filter + From/To. **Ledger:** From/To on top of the type
  filter. Both keep the filter bar visible in empty and loading states, with
  "No … match these filters" wording.
- **Sent:** channel (texted/printed) + session.
- **Payment-return empty reveal** now branches on `pins_revealed_at` (tested
  both ways). Set means shown on an earlier visit: printed slips, no longer
  stock. Unset means the 15-minute window expired: still stock, fresh PIN on
  issue. The confirm response is read before this page's reveal, so the field
  reflects earlier visits only.
- Shared `components/shared/date-range-fields.tsx` (`DateRangeFields` +
  `dateRangeParams`), the audit log's From/To layout made reusable. The audit
  log itself was left as is.
- Not screenshotted: Docker was stopped at the time.

### Result Cards phase 2, step 5: card history and platform credit adjustments (2026-11-10)
- **Student page → "Result card" section** (`StudentResultCardSection`). Shown only
  with `manage_scratch_cards` via `useHasSchoolPermission`, which is false
  while `/me` loads and in the teacher view (teachers open this page too).
  - **Parent numbers:** that student's contacts (`?student=`) with
    add/edit/make main/remove, reusing `ContactsList` and `ContactFormDialog`.
    It says where texts go when none is saved (a linked parent account's phone).
  - **Cards issued:** `StudentCardHistory` (`card-assignments/?intended_student=`,
    newest first). Each row shows serial, reason (Issued / Replaced: lost /
    Replaced: never arrived / Sent again), Current or Replaced, delivery pill,
    texted-to (masked) or printed, and the **mismatch** line (shown, never acted
    on, per the handoff). Tested.
  - Live: renders on a real FGC student with no errors. FGC has no cards, so
    only the empty state was seen.
- **Platform: `AdjustCreditsDialog`** ("SMS credits" on the platform school
  detail). Add or remove, credits, required reason, a key per opening reused
  on retry; `POST /wallet/adjustments/` with signed credits. Staff can't
  read a school's balance (`GET /wallet/` is school-only), so the result
  toast shows `balance_after`. Like the other platform dialogs it isn't
  permission-gated client-side (Super Admin gets `adjust_school_wallets` on
  migrate; others get the server's 403 as a toast). Tested (signs, trim,
  same key on retry). **Not verified live:** no platform-admin session was
  used.
- With this, **every route from the SMS/wallet/issuance backend is consumed**
  except the deliberate ones: the single-item detail routes
  (`wallet/topups/{id}/`, `scratch-cards/{id}/`, `outbound-messages/{id}/`)
  and the server-to-server webhooks. (platform admins credit
  or debit a school's wallet, `adjust_school_wallets`).

### Auto-generated admission numbers (2026-11-17, backend 95699ce)
Branch `feat/auto-admission-number`, kept off `development` until that is merged
to main.
- **Backend:** admission numbers are allocated from a per-school
  `AdmissionNumberCounter` as `{slug[:5].upper()}-{n:06d}` (e.g. `FGC-000005`),
  never reset. `POST` add-student no longer takes `admission_number` (sending it
  is silently ignored). The bulk-import header must be **exactly**
  `first_name, last_name, gender, date_of_birth, class_name, arm_name, email`;
  the old template with `admission_number` is rejected as a whole file. Preview
  returns *provisional* numbers (counter not advanced); commit allocates the real
  ones. Migration `accounts.0012` **renumbered every existing student**, oldest
  first, and rewrote synthetic emails to match.
- **Frontend:**
  - Add-student form: the admission-number field is gone (schema, payload, type).
    A line says it's assigned automatically; `StudentCredentialsResult` already
    shows the returned number, so that's where the admin first sees it.
  - Bulk import: `BULK_IMPORT_HEADER` (exported from `bulk-import-template.ts`)
    drops the column; `bulk-import-template.test.ts` pins it to the backend set.
    Upload instructions updated. The preview table labels the column
    "Admission no. (expected)", greys the values, and says numbers can shift if
    another student is added before import.
- **Verified live** (preview only, no writes, FGC): the old header is rejected
  with "CSV columns must be exactly…"; the new one previews with `FGC-000005`.
  Not clicked through in the browser.
- **Open questions for the backend / the school:** the renumbering changes every
  student's sign-in identifier, invalidates admission numbers on printed slips,
  sent SMS and downloaded CSVs, and breaks re-importing an old parent-numbers
  CSV keyed on the old numbers. Schools can no longer keep their own numbering.

### Landing: schools using SchoolOS (2026-11-17)
Same branch. `SchoolsUsingUs` sits directly under the hero: a two-tone display
sentence ("**980+ students** and **45 staff** are already on SchoolOS.") beside
the three schools' crests, unboxed, split by hairlines, greyscale until hover.
- **First version was rejected as ugly** (stat tiles, white boxed logos, a big
  "3"). Kept from that: never headline the school count, it reads as small;
  the crests say it. Never box a logo; cut it to transparent instead.
- **The headcounts are live since 2026-11-18** (backend cb9e018, public
  `GET /api/schools/stats/`). `lib/landing/public-stats.ts` fetches it
  server-side, `next: { revalidate: 3600 }` (the backend caches its totals an
  hour too) with a 5s timeout, so `/` stays static at **1h revalidate**
  (confirmed in `next build`). Students ≥100 are floored to the ten below with
  "+" (983 → "980+"); staff = teachers + school_admins, exact under 100. A
  failed fetch or zero students falls back to `fallbackTotals` (the 2026-11-17
  figures). Verified rendered: backend down → "980+ students and 45 staff";
  against a stand-in returning 1,234 / 41+9 → "1,230+ students and 50 staff".
- **The crests are still hand-picked**, deliberately. The endpoint's `schools`
  is every School row, consented or not (test and trial schools included), and
  its logos are presigned for an hour, which a cached page outlives. Add a
  school to `SCHOOLS_USING_US.schools` only once it has agreed.
- Parents are deliberately not counted: the overview doesn't report them.
- Logos are static imports from `components/landing/assets/schools/`: transparent
  PNGs cut with sharp from the white originals (near-white keyed to alpha with a
  soft 225-248 ramp, trimmed, capped at 400px). `mix-blend-multiply` was tried
  first and left faint lighter rectangles behind the crests. A logo is keyed by
  school id, so a missing one fails the type-check.
- Checked by screenshot at 1440px and 500px (headless Chrome won't go narrower).

### Install prompt for the PWA (2026-11-17, development)
Teachers couldn't install the app without being walked through it.
`features/pwa-install/`. No backend change; the manifest and worker already
met installability.
- **Pieces:** `install-environment.ts` (pure: UA + flags → platform, in-app
  browser, iOS browser, standalone; `resolveInstallMethod` picks one of
  installed / prompt / ios-safari / ios-other / in-app / android-manual /
  desktop-manual). `install-prompt-store.ts` captures `beforeinstallprompt`
  (preventDefault, stashed, single-use) and `appinstalled`.
  `InstallBanner` sits at the top of every dashboard page on phones/tablets.
  `InstallGuideDialog` (mounted once in the shell; a zustand flag opens it)
  shows the steps. `InstallMenuItem` adds "Install app" to the account menu
  on every device until installed.
- **The listener attaches at module load, from the root layout**
  (`InstallPromptCapture`), not in an effect: Chrome fires the event once per
  page load, often before AuthGuard renders the dashboard, and a missed one is
  gone until reload. Side effect: Chrome's own install infobar is suppressed
  on the apex too, which is wanted, since an apex install has no school in it.
  **Each school installs from its own subdomain.**
- **iOS has no install prompt at all** (every iOS browser is WebKit). Safari
  gets Share → Add to Home Screen; Chrome/Edge on iOS the same route (iOS
  16.4+), with a "use Safari on older iPhones" note.
- **The main reason installs failed: WhatsApp's built-in browser.** Built-in
  browsers (WhatsApp, Facebook, Instagram, TikTok, Snapchat, Android WebView)
  can't install anything, so they get "Open this page in Chrome/Safari" plus
  the school's `/login` link to copy. Android WhatsApp opens Chrome Custom
  Tabs, whose UA is plain Chrome, so it falls to `android-manual`, whose note
  says to choose Open in Chrome first.
- **"Installed" is remembered** in `schoolos-pwa-installed` (set on
  `appinstalled` or an accepted prompt), because Chrome stops firing the prompt
  once installed and the tab would otherwise fall back to manual steps.
  Dismissing the banner hides it for 14 days
  (`schoolos-install-banner-dismissed-at`); the menu item stays.
- **Copy uses ’ and “ ”, not `&apos;`/`&quot;`.** With an entity in the text
  right after a `<Key>`, the space before it was missing from the rendered DOM
  ("Sharebutton"); confirmed by reading the live DOM, fixed by the literal
  characters. Grepped: no other component had the pattern.
- **Verified:** 23 tests (real UA strings per case, the store, banner flows),
  each behaviour broken once to confirm a test fails. Puppeteer screenshots at
  360px with a fake teacher token (backend was down; the shell needs only
  claims) for Android, iPhone Safari, WhatsApp on iPhone and Android, and the
  account menu. Headless Chrome fired a **real** `beforeinstallprompt`, and the
  banner switched to "Install". The guide opened from the menu, closed, and the
  page stayed clickable twice running.
  **Not verified:** a real install on a physical Android phone or iPhone.
- **Fixed 2026-11-18: "Install app" missing in desktop Chrome**, even in a
  fresh incognito window, while Safari showed it. The "running as the app"
  check included `display-mode: fullscreen`, and Chrome reports that for an
  **ordinary tab** whenever the browser is full-screen (F11, the Mac green
  button); verified in Chrome, where a plain tab goes from `browser` to
  `fullscreen` on `requestFullscreen()`. Now `isAppDisplayMode` checks only
  `standalone` and `minimal-ui`; our manifest never asks for fullscreen.
  Regression-tested. Also by design: the platform admin panel's menu has no
  Install item (each school installs from its own subdomain).
- **Known gaps, not built:** an install made before this feature shipped, or
  after clearing site data, isn't remembered, so the menu item shows again.
  Uninstalling leaves the flag set, so the item stays hidden; fixable by
  clearing the flag whenever `beforeinstallprompt` fires. Android Chrome could
  detect an existing install via `getInstalledRelatedApps`; needs a manifest
  `related_applications` entry and a real-device check per subdomain.

### Warn before submitting a part-filled subject (2026-11-18, development)
Asked: "if a teacher submits after CA 1 and the admin approves, does CA 2 need
approving again?" Worse: **approval locks the whole subject for the term**
(one submission per arm × subject × period; `bulk_enter_scores` refuses every
write once APPROVED). CA 2 can't be entered at all until an admin with
`unlock_results` unlocks it (back to SUBMITTED, not DRAFT), then approves again.
The backend's approve doesn't check completeness.
- `SubmitResultBar` now opens a confirm **only when an assessment has
  students without a saved score** (`findIncompleteComponents`, counts from
  the saved grid, clamped to roster size). It lists each gap ("CA 2: 12 of 35
  entered", "Exam: Not started"), says approval locks the term, and focuses
  **Keep entering scores**; **Submit anyway** still works. A complete sheet
  submits with no dialog, which keeps the earlier "no confirm on a reversible
  action" reasoning where it still holds.
- Bar copy: "Submit when every assessment is in … Save keeps your work as you
  go."
- Gaps are computed inside the bar, not in `ScoreEntryPage`: passing
  `components` to a helper there tripped `react-hooks/preserve-manual-memoization`,
  so the React Compiler skipped the whole page.
- 8 tests; the gate was broken once to confirm 3 fail. **Not seen in a browser:**
  the local backend was down, and the page needs real scores.
- **Possible follow-up:** the same gap list on the admin's Result Review before
  Approve.
- **Reported the next day: "Keep entering scores" was unreadable until hover.**
  It was a `<Button>` inside `ui/alert-dialog`'s styled `AlertDialogCancel
  asChild`. Radix's Slot concatenates class lists without tailwind-merge, so
  the button carried Cancel's outline classes too: white background, primary
  button's white text. Now uses the bare `AlertDialogPrimitive.Cancel/Action`
  from `radix-ui`. **Never nest a styled `Button` inside `ui/alert-dialog`'s
  Action or Cancel**; use the primitive, or pass classes to the wrapper. No
  other component did (the many `DialogClose asChild` add no classes).

### Result Review: status filter, so the dashboard's counts land together (2026-11-18, development)
**Reported:** clicking "4 awaiting your review" on the admin home opened
`/results/review` with those 4 scattered across the server's pages (1 on page
1, 1 on page 2, 2 on page 3). The card counts the whole term (`useReviewQueue`
fetches every page); the review list pages the server 25 at a time, ordered
`-created_at`, with no status filter or ordering param (the gap noted under
"Real backend gaps").
- **Status filter** on the review page: All statuses / Awaiting review / Sent
  back / Not submitted / Approved. With a status picked, the page reads the
  **whole term** from `useReviewQueue` (same query key as the dashboard, so it's
  cached when arriving from there) and `pageByStatus` filters by status, class
  and subject, sorts, and pages 25 here. "All statuses" is unchanged server
  paging, and its line still says "on this page".
- The dashboard rows link to `?status=submitted|rejected|draft`, read
  server-side in the route (`parseStatusFilter`, no Suspense), like broadsheet.
- With a status, the line reads "4 awaiting your review this term", a real
  whole-term figure. The page clamps when approving shrinks the list under it.
- Tests: `review-queue-filter.test.ts`, and `review-queue-page.test.tsx` against
  a fake endpoint that pages like the real one (60 rows, awaiting at 0/30/50/55).
  Forcing server paging back, the two status tests fail.
- **Superseded the same day by server-side filtering** (backend cb9e018 added
  `status` to `filterset_fields` and `ordering` over status/created_at/
  submitted_at):
  - The review page is server-paged again in every view and sends `status`
    when picked. It always sends `ordering=-status,-created_at`: the status
    strings sort descending as submitted, rejected, draft, approved, which is
    the queue's priority order, so awaiting work leads **across the term**
    even with "All statuses". A test pins that the strings still sort that way.
  - The line above the list uses whole-term counts: "4 awaiting your review
    this term, listed first", or "on this page" only when class/subject narrow it.
  - `getSubmissionStatusCounts` makes four `page_size=1` requests and reads
    `count`. The **admin home card** now uses those (`useAdminResultsProgress`)
    instead of downloading the whole term. The teacher home card and Publish
    Results still use `useReviewQueue`, because they need the rows.
  - An out-of-range page (DRF 404 "Invalid page.", e.g. after approving the
    last row on page 2) steps back one (`isNotFoundError`). Tested, and the
    test fails without it.
  - `pageByStatus` is removed.

### Remarks no longer need behaviour traits (2026-11-18, development)
**Bug:** on `/results/behaviour`, a category with no traits replaced the whole
student list with "No affective traits are set up", and the **class teacher's
remark box went with it**. That screen is the only place the remark is written,
so a school that doesn't rate behaviour couldn't fill that report-card section
at all. A school rating one category lost the remark boxes on the other tab.
- `resolveTraitView` (pure) returns the categories that have traits for this
  class's level, the one to show (the teacher's pick if it has traits, else the
  first that does), and its traits.
- The student list always renders: name, result line, remark. Scales appear
  only when there are traits. The toggle shows only when **both** categories
  have traits; with one, a "Psychomotor traits" label. With none, the heading
  becomes "Remarks", a note says the school doesn't rate behaviour (admins get
  a link to Behaviour Traits), and the Save ratings bar is hidden.
- The remark stays on this screen, not moved: it comments on results and
  conduct together, and the block already shows the result line above it.
- Tests: `trait-view.test.ts`, `behaviour-student-block.test.tsx`, and
  `behaviour-page.test.tsx` (hooks stubbed). Run against the old page, the
  no-traits and one-category cases fail. **Not seen in a browser:** the local
  backend was down.

### Admin home "Total Students" read above the licensed seats (2026-12-03, development)
**Cause:** the tile counted `GET /students/?is_active=true`, which filters on
`membership__is_active`, the student's **account**. Graduating, transferring,
withdrawing or expelling a student changes only `enrollment_status`
(`UserService` bulk status change); the account stays on so history and parent
access survive. Every student who had ever left still counted, while capacity
(`_get_student_count`) counts only `active` + `suspended`.
- The tile now uses the Subscription page's existing `getSeatUsage` (two
  `page_size=1` counts by `enrollment_status`), so all three agree: backend
  check, Subscription meter, home tile.
- Its subtitle reads "of 1,120 seats" from `student_capacity` on the school
  detail (billing fields go to this school's admins). It falls back to
  "enrolled" if capacity is missing or that request fails; the count still shows.
- `dashboard-api.test.ts`: 1,000 active accounts against 980 seat-holders.
  The old code renders "1000", the fix "980". **Not checked against real data:**
  `school_os_web` wasn't running.
- **Rule:** to count current students, filter on `enrollment_status`, never
  `is_active`. Staff tiles still use `is_active`, which is correct for staff.

### Processing-fee notice at checkout (2026-12-03, development)
The payer now bears gateway charges (switched in the Paystack and Flutterwave
dashboards, not in code), so the amount on the gateway's page is above the
total we show. `GatewayPicker`, used by both checkouts (Buy result cards, SMS
top-up), now says under the choice: "A small processing fee from {Paystack |
Flutterwave} is added at checkout, so you'll pay slightly more than the total
above." No figure, because the gateway computes it per provider and card.
Tested (`gateway-picker.test.tsx`). Nothing on the marketing site quotes a
card or SMS price, so nothing else needed it.

### Dialogs off-screen on older Android; score sheet "unsaved" after saving (2026-12-04, development)
Reported from a teacher's tablet with photos.

**1. Every dialog hung off the bottom-right on older browsers.** `ui/dialog`
and `ui/alert-dialog` centred with `top-1/2 left-1/2 -translate-x/y-1/2`.
Tailwind 4 emits that as the standalone `translate` property (confirmed in the
built CSS), which Chrome only supports from **104**, and budget phones and
tablets often run older Chrome. Ignored, it put the modal's top-left corner at
the screen's centre.
- Both now centre with `top/right/bottom/left-0 m-auto h-fit` plus
  `.modal-fit` (globals.css, `@layer components` so a screen's own `max-h-[…]`
  wins): `max-height: calc(100vh - 2rem)`, upgraded to dvh under `@supports`,
  because dvh is Chrome 108+ and an uncapped tall modal's auto margins go
  negative. Every dialog in the app is built on these two.
- Verified with puppeteer on the install-guide dialog at 360×780, 800×1280,
  1280×800 and 740×360, normally and with `*{translate:none}` injected to
  imitate old Chrome: all centred and on-screen. The old code under the same
  injection measured top-left at 400,640 on 800×1280, 48px off the right:
  the reported bug.
- **Rule:** don't centre fixed overlays with `-translate-1/2` in this app.
  Icons still vertically centred that way (inputs, sidebar) only shift a few
  px on old Chrome; cosmetic, left alone.

**2. "Saved 8 scores." above "8 unsaved changes".** Two causes:
- `onSuccess` only invalidated. The screen decides "unsaved" against the
  cached scores, which stayed stale until the refetch landed (seconds on a
  school connection). It now `setQueryData`s the response's `applied` rows into
  that sheet's cache first (`mergeSavedScores`, keyed on student and
  component), then invalidates as before. Same ScoreSerializer shape.
- **`getScores` read one page of 100.** A subject has one row per student per
  assessment (35 × 3 = 105), the backend lists `-created_at` with
  `max_page_size` 100, so the oldest scores dropped: empty boxes for saved
  scores, undercounted tab progress and submit warning, re-saved old scores
  "unsaved" forever, and **the admin review dialog showed an incomplete sheet
  before Approve**. It now reads every page.
- `use-enter-scores.test.ts`: the cache is updated before a never-ending
  refetch; 105 rows across two pages. Each fails on the old code (the old
  `getScores` returns 100).

### Publish Results waited on deactivated subjects (2026-12-07, development)
SPNPSS couldn't remove two unapproved subjects from an arm (the backend
refuses once scores exist), so they deactivated them school-wide. The backend
then locks without them: `_expected_subjects_for_arm` filters
`is_active=True`. Publish Results still listed them as "scores started, not
submitted" and never showed the button, because `GET
/class-arms/{id}/subjects/` returns every offering, deactivated subjects
included (`subject.is_active: false`), and the page used them all.
- `lockableSubjects` (lib, tested) keeps only active subjects, missing flag =
  active, and the page's readiness list uses it. Frontend-only; the backend
  was already right.
- **Score entry needed nothing:** `my-assignments` already filters
  `subject__is_active=True` (academic/services.py), so a deactivated subject
  leaves the teacher's sheets on the next online load. The persisted offline
  copy can show it until then, and saving to it is refused server-side.
- **Status counts exclude deactivated subjects** (`useSubmissionStatusCounts`,
  so the admin home card and the review queue's summary): the four status
  counts, minus each deactivated subject's own submissions (fetched per
  subject; `excludeSubmissions` is pure and tested). The endpoint can't filter
  on subject activeness. Deactivated ids come from `useSubjects` and are in the
  query key, so deactivating recounts.
- **Result Review** can't drop those rows from its server-paged list, so it
  labels them "Subject deactivated". With a status picked, the summary leads
  with the dashboard's figure: "3 awaiting your review this term, plus 1 for a
  deactivated subject, which doesn't hold up publishing".
- `getSubjects` read one page of 100 (`max_page_size`); a Primary + JSS + SSS
  school can pass that. It now reads every page.
- Tests: `use-review-queue.test.ts`, plus a labelled-row case in
  `review-queue-page.test.tsx`. Both fail with the subtraction removed. Its
  step-back test now waits for Next to go, because page 1 first renders from
  cache (27 rows) before refetching (25); it was racing that.

### Subjects turned off on one arm (2026-12-10, development)
The backend now **deactivates the offering** (`ClassArmSubjectOffering.is_active`)
when a subject with scores is removed from an arm, instead of refusing, and
re-offering it reactivates that row. So a subject can now be off in two ways:
school-wide (`subject.is_active`) or on one arm (`offering.is_active`).
`GET /class-arms/{id}/subjects/` returns both kinds.
- **`isActiveOffering`** (`lib/school/active-subject.ts`) requires both flags,
  mirroring `_expected_subjects_for_arm`. Used by `lockableSubjects` (it only
  checked the subject before), broadsheet columns (the second pass for subjects
  the payload still has scores for is kept, for broadsheets locked before the
  deactivation), the leaderboard's subject picker, the review queue's
  arm-scoped subject filter, My subjects, and Teaching Assignments.
- **Teaching Assignments** treated an inactive offering as offered, so it
  couldn't be re-offered. It now drops out of the coverage list and reappears
  in "Add subjects", which warns when a ticked subject was removed after scores
  were entered: adding it back brings those scores back into results.
- The remove-subject confirmation no longer says removal is impossible once
  scores exist.

### Clearing scores (2026-12-14, development)
`POST /api/scores/bulk-clear/` `{class_arm_id, subject_id, academic_period_id,
cleared_at?, entries: [{student_id, grade_component_id}]}`. Deletes the cells
and writes a `ScoreClear` tombstone, so an older queued bulk-enter can't put
one back (it comes back `skipped`, reason containing "cleared"). A clear older
than an existing mark is skipped "a newer mark exists". Same gates as
bulk-enter: assigned teacher only, 400 for the whole batch once approved.
- **Emptying a box is now a change, and Save sends it.** Before, an emptied box
  was never sendable and "Clear column" only blanked the device draft (the saved
  scores came back on the next refetch). Now `useScoreDraft` returns `cleared`:
  boxes holding an explicit `""` where the server (or the queue) still has a
  score. Save sends `changed` to bulk-enter and `cleared` to bulk-clear, both
  stamped with the tap time. Never send 0/null through bulk-enter to mean empty.
- **On the offline queue, unlike "Unmark all".** Clearing here is part of the
  same Save as typing, so an online-only clear would make Save behave
  differently depending on the column. Tombstones make ordering irrelevant.
  `registerScoreClearDefaults` (QueryProvider) holds all success/error handling
  so a rehydrated clear behaves the same.
- **Queue state reads both keys.** `usePendingScores` reports a queued clear as
  `""` (so it counts as committed), `useScoreQueue` counts clears, and
  `useLastScoreRejection` covers refused clears ("couldn't be removed").
- **A queued clear must survive an offline refresh:** `unconfirmedByServer`
  counts an emptied box whose score the server still holds, so the stored
  draft isn't dropped early (the same bug the 2026-09 offline fix was about).
- **`clearAll` writes `""` per student**, not `{}`. An empty object reads as
  "untouched", which the next refetch refilled.
- **Skipped clears put the score back.** The draft still holds `""` over a
  score that won; left alone it reads as a pending clear, one Save from erasing
  the newer mark. The defaults strip those `""`s from device storage, and an
  open sheet restores them from cache once per finished clear (`useScoreDraft`,
  seeded with clears that finished before mount so they aren't replayed).
- Footer says "N saved scores will be removed." in clay, since an empty box
  looks the same whether it's being cleared or was never filled.
- Tests: `use-clear-scores.test.ts` (cache removal, tapped-at time sent as-is,
  skip patches storage, refusal), and five new cases in
  `use-score-draft.test.tsx`. **Not verified live or clicked through**,
  including offline.

## Next up

Nothing is queued. The last full route audit (2026-08-31) found the backend
essentially fully consumed: of ~130 registered routes, the only unwired ones
were four detail routes whose list response already carries everything
(`audit-logs`, `class-arm-results`, `result-remarks`,
`subject-result-submissions`) and the flat `academic-periods/` list, which is
read nested inside sessions. All deliberate, none overlooked.

Re-audit rather than trust this: the backend moves between sessions, and a
path-level diff misses new *methods* and *query params* on a path already
marked consumed. Grep the hand-written `create`/`update`/`partial_update`/
`destroy` methods and every `filterset_fields` declaration, not just the URL
resolver.

## Real backend gaps

What still needs backend work the frontend cannot do alone. Re-verified
2026-09-01.

- ~~Clearing an attendance register~~ **Shipped 2026-10-18**, see "Clear register (Unmark all)" below.

### Clear register, labelled "Unmark all" (2026-10-18, backend 4d8a9aa)
A school marked a Saturday by mistake and had no way to undo it.
- **Backend:** `POST /api/attendance/bulk-clear/` `{class_arm_id, date,
  student_ids, cleared_at?}`, teachers only. It deletes those marks and writes an
  `AttendanceClear` tombstone, so an older queued `bulk-mark` is skipped. A newer
  one wins, on the same last-write-wins clock as `marked_at`. Response is
  `{cleared: [ids], skipped: [{student_id, reason}]}`. There's **no reason
  field** (we had asked for one); the audit log records each deleted mark.
- **Frontend:**
  - `ClearRegisterButton` (labelled **"Unmark all"**, matching the screen's "Mark N remaining present"; "Clear" read as discarding unsaved typing) sits in the register footer when the date has saved
    marks. Its confirm names the arm and the full date, weekday included.
  - `useClearRegister` is **online only** (`networkMode: "always"`, not on the
    offline queue). It's disabled offline, while this register's marks are
    queued (they'd land after the clear and be skipped), or while saving.
  - `clearRegisterStudentIds` sends the roster **plus** anyone with a saved mark
    here, so students who have since moved arm are cleared too.
- **Order on success is load-bearing:** `setQueryData` removes the cleared marks
  from the cached register *before* `onCleared` → `reset()` drops the device
  draft. Reset alone reseeds from the stale cache, and the old marks reappear
  (the draft doesn't reseed on a later refetch). Both were checked by breaking
  them in `use-clear-register.test.tsx`.
- **Not verified live:** local FGC's trial has expired (writes 403), and the
  one subscribed local school has no enrolments. Extend FGC's local access to
  click through it.

**Shipped the day before:** `WeekendNotice`, an amber "Saturday, Oct 11 is a
weekend" warning above the register, shown to markers only. It warns rather
than blocks, because some schools hold Saturday classes.

- **No backend app at all:** Admissions · Expenses · Payroll · Messages ·
  SMS/WhatsApp · Events & Calendar · Timetable · CBT · Transport. These are the
  nav items hidden as unbuilt, and the same list the landing page presents as
  roadmap rather than features.
- **Online fee payment is unbuilt server-side**, not merely unwired.
  `PaymentSource.PAYSTACK`/`FLUTTERWAVE` are unused enum slots,
  `Payment.gateway_reference` is written by nothing, and there is no webhook
  endpoint. A gateway-integration project (initiate, verify, webhook,
  idempotent recording), not an addition.
- **`ClassArmSubjectResultSubmissionViewSet` has no `status` filter and no
  ordering param** (`results/views.py:108-109`: `filterset_fields =
  ['class_arm', 'subject', 'academic_period']` only). Result Review moved to
  real server pagination on 2026-09-05 specifically to stop fetching the
  whole term up front, which cost it two things that request could no longer
  ask for: an accurate "N awaiting your review" count across the full term,
  and the submitted-first priority sort. Adding `status` to `filterset_fields`
  would restore the count (a cheap `?status=submitted` request's `count`
  field); an ordering param (even a fixed one that puts `submitted` first)
  would restore the sort. Neither is a frontend gap — there's nothing left to
  build there without one of these.
- **Five school permissions gate nothing server-side** — `delete_staff`,
  `delete_fees`, `edit_attendance`, `export_fees`, `send_sms`. They're grantable
  in the Roles editor and grant nothing. `edit_attendance` is the most
  misleading: marking is teacher-only by design, so no admin can ever mark a
  register whatever is ticked. Backend's call whether to implement or drop them.
  (Was seven until 2026-10-09: `delete_students` now gates student delete and
  `edit_staff` gates teacher offboarding.)
- **Audit log:** no export endpoint (the NDPA-compliance ask); no `target_type`
  filter, so "every change to Students" isn't expressible; `search` covers the
  actor only, not who was affected; and the 97 action strings are hardcoded in
  `features/audit-logs/lib/actions/` — a catalog endpoint like
  `school-admin-roles/permissions/` would remove that coupling.
- **`PUT /subjects/bulk-update/` 500s on a name swap.** The service's own
  validation permits it, then its row-by-row save trips the unique constraint
  mid-loop. Order-dependent. See `docs/asks/subject-bulk-update-swap-500.md`;
  the bulk editor blocks the case client-side meanwhile.
- **Platform admins receive full student records** for every school — name,
  email, gender, photo, class. The panel now displays only admission number and
  class, but that's display-only. See `docs/asks/platform-student-exposure.md`.
- **Only teachers can edit their own profile.** `PATCH /teachers/:id/`
  (2026-10-13) covers a teacher's name, phone and photo. `ParentProfile` and
  `SchoolAdminProfile` still have no update route and `/api/users/` is
  POST-only, so an admin-only, parent or student account still can't change
  its own name, phone or photo, and `/profile` is read-only for them.
- **`school_os_web` will not boot without four AWS env vars.**
  `config/settings/base.py:161-164` reads `AWS_ACCESS_KEY_ID`,
  `AWS_SECRET_ACCESS_KEY`, `AWS_STORAGE_BUCKET_NAME` and `AWS_S3_REGION_NAME`
  through `config()` with **no default**, so a missing one raises
  `UndefinedValueError` at import time and the container exits 1. Neither `.env`
  nor `.env.example` carries them, so there is nothing to copy from — which
  makes this a fresh-clone blocker, not just a local one. Adding them to
  `.env.example` (empty, as documentation) would have made it self-evident.
  Until they're set, every screen is unreachable, upload or not.
  **Also needs the bucket's CORS to allow the frontend origin** — Django's
  `CORS_ALLOWED_ORIGINS` has no say over a direct-to-S3 POST, and a bucket
  rejection surfaces in the browser as an opaque `TypeError` with no response.
- **Unit tests are new (2026-10-15) and cover pure logic only so far.** The
  offline draft hooks and every screen are still untested: `tsc`/`eslint`/
  `build` all passed while three borders were missing from score entry and
  while the offline cache was deleting itself. Treat "it builds" as
  unverified for anything outside the Testing section's coverage list.

Open asks live in `docs/asks/`. Delete one when it ships.

## How to work in this repo
- One concern per prompt. State your plan, then build. Run `lint` + `test` + `build` and show results before "done".
- Read the backend code in `SchoolOS-backend` to confirm any contract rather than assuming — it changes between sessions, don't trust your own earlier read without a fresh check. Its `docs/*-frontend-handoff.md` files are useful for *flows and gates*, but the serializers, views and services are the contract; where they disagree, the code wins.
- **Verify live where you can.** The backend runs under Docker (`docker compose up` from `SchoolOS-backend/`). To exercise an endpoint as a specific persona without a password, mint a token in the shell:
  `docker exec -i school_os_web python manage.py shell` → `SchoolAccessToken.for_membership(m.user, m)` (returns an `(access, refresh)` tuple; `str(access)` is the JWT). Test permission-sensitive endpoints with a **teacher-only** membership — several bugs here were invisible from an admin account.
- Keep API calls isolated in `features/*/api/*` so a shape change is a one-file edit.
- **`tsc` + `eslint` + `build` passing is not verification.** Unit tests cover only pure logic so far (see Testing). None of those three can see a missing border, wrong copy, a broken render-time seed ordering, or a cache that deletes itself. Say plainly what was and wasn't checked, and click through anything touching offline state, styling, or permissions.
