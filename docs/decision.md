# Architectural & Technical Decision Log (ADR)

**Project:** Syllabus-Based Virtual Language Lab  
**MVP Scope:** Practical 3 – Prefix and Suffix Vocabulary Builder  

This file records major architectural and technical decisions, the rationale behind each choice, the date approved, and the alternatives considered.

---

## ADR-001: Frontend-Only MVP Architecture (No Backend, Database, Auth, or AI)

- **Date:** 2026-12-17
- **Status:** Approved
- **Decision:** Build MVP v1.0 as a 100% client-side Single Page Application with no backend server, no database, no user authentication, and no external AI or API dependencies.
- **Reason:** Directly satisfies [prd.md](./prd.md) FR-14, NFR-07, NFR-09, and Section 9. Eliminates hosting costs, setup friction, login barriers for diploma students on smartphones, and premature infrastructure complexity.
- **Alternatives Considered:**
  - *Node/Express + SQLite/PostgreSQL backend:* Deferred to Phase 5 (only needed when institutional multi-device records and faculty dashboards are introduced).
  - *LLM/AI API integration for dynamic word generation:* Explicitly excluded in PRD §9.1 due to cost, latency, reliability, and syllabus-control risks.

---

## ADR-002: React + Vite + JavaScript as MVP Technology Stack

- **Date:** 2026-12-17
- **Status:** Approved (Revised per User Stack Preference)
- **Decision:** Use React + Vite + modern JavaScript (ES2022+ / JSX) for the frontend application.
- **Reason:** Provides clean component modularity (NFR-05), fast mobile-optimized static builds (NFR-03), free/open-source tooling (NFR-09), and straightforward syntax for an individual student developer to read, modify, and extend without a TypeScript compilation step.
- **Alternatives Considered:**
  - *React + Vite + TypeScript:* Strong static typing, but adds type-syntax complexity unnecessary for a focused single-practical MVP when unit tests validate data schemas.
  - *Vanilla HTML/CSS/JS:* Zero build step, but increases boilerplate and makes modular state management and multi-practical scaling harder.
  - *Next.js:* Adds SSR/routing complexity unnecessary for a frontend-only prototype.

---

## ADR-003: CSS Modules with CSS Custom Properties for Styling

- **Date:** 2026-12-17
- **Status:** Approved
- **Decision:** Style the application using CSS Modules (`*.module.css`) paired with global CSS custom properties (`src/styles/tokens.css`).
- **Reason:** Zero runtime overhead, native browser standards, scoped component styles (preventing class collisions), clean centralized design tokens for contrast/accessibility (NFR-04), and easy readability for student developers without requiring familiarity with utility-class or CSS-in-JS abstractions.
- **Alternatives Considered:**
  - *Tailwind CSS:* Fast for rapid prototyping, but adds utility-class noise in JSX and extra toolchain config not needed for a focused 6-view app.
  - *UI Component Libraries (MUI, Bootstrap, Chakra):* Unnecessary bundle size and opinionated styling overhead (violates NFR-03 and rules against unnecessary dependencies).

---

## ADR-004: React `useReducer` + Context & `localStorage` Progress Persistence

- **Date:** 2026-12-17
- **Status:** Approved (Revised to Include `localStorage` in MVP)
- **Decision:** Manage practical progression, answers, score state, and restart resets using a pure `labReducer` exposed via React Context, paired with explicit stage navigation (`landing -> intro -> root-words -> activities -> assignment -> result`) and safe browser `localStorage` persistence (`src/engine/storage.js`).
- **Reason:** Keeps runtime dependencies to React alone (`react`, `react-dom`), prevents students on mobile browsers from losing progress on accidental tab refreshes, and keeps `Restart Practical` deterministic by clearing both React state and `localStorage`.
- **Alternatives Considered:**
  - *In-memory React state only (no `localStorage`):* Simpler, but loses student progress if a mobile browser refreshes or sleeps the tab.
  - *Redux Toolkit / Zustand:* Overkill for a single-practical client-side state.
  - *React Router:* Deferred until Phase 2 when multiple practicals justify URL deep-linking.

---

## ADR-005: Local JSON Practical Registry & Pure JavaScript Assessment Engine

- **Date:** 2026-12-17
- **Status:** Approved
- **Decision:** Isolate all Practical 3 syllabus text, root words, 20-word assignment data, and questions inside `src/content/practicals/practical-3.json` (exposed via `src/content/registry.js`), and isolate all answer validation, progress math, storage, and scoring logic inside pure JavaScript modules under `src/engine/`.
- **Reason:** Enforces PRD NFR-05, §8.4, and §13.5/§13.7—ensuring UI components contain zero hardcoded syllabus content, assessment logic can be unit-tested independently of the DOM, and future practicals from MSBTE 7G502/7G602 can be added by creating new JSON data files without rewriting UI or scoring code.
- **Alternatives Considered:**
  - *Embedding questions and word lists inside React view components:* Fast initially, but violates PRD FR-03/FR-08/NFR-05 and blocks future practical reuse.
  - *Fetching external JSON over HTTP:* Unnecessary network failure surface for a self-contained static MVP.

---

## ADR-006: Vitest + React Testing Library + Playwright Testing Stack

- **Date:** 2026-12-17
- **Status:** Partially Implemented (Vitest + RTL Active; Playwright Deferred)
- **Decision:** Use Vitest + React Testing Library (`jsdom`) for unit/component tests and Playwright for real-browser E2E and mobile-responsiveness viewport tests.
- **Reason:** Vitest integrates natively with Vite for sub-second feedback on scoring/validation rules and UI states, while Playwright verifies real mobile touch layouts (`320px`, `375px`, `390px`), horizontal overflow checks, keyboard accessibility, and complete end-to-end student flows in real browsers. In MVP v1.0, Vitest + RTL (`tests/unit/engine.test.js` and `tests/components/AppFlow.test.jsx`) are configured and passing; `@playwright/test` was kept out of initial dependencies to keep the install lean and can be added whenever browser E2E automation is run.
- **Alternatives Considered:**
  - *Jest:* Requires extra TypeScript/ESM transformer configuration alongside Vite.
  - *Manual testing only:* Insufficient to guarantee regression-free scoring accuracy (NFR-06) and zero horizontal scroll across viewports (NFR-01).

---

## ADR-007: Strict MVP Scope Limited to Communication Skills Practical 3

- **Date:** 2026-12-17
- **Status:** Approved
- **Decision:** Implement only **Practical 3: Formulate 20 Words Using Prefix and Suffix** in MVP v1.0. Any future practicals are either omitted from interactive navigation or marked non-interactive until implemented.
- **Reason:** Directly enforces PRD FR-01, §8.1, §9.5, and §13.2, ensuring high quality, complete syllabus accuracy, and timely delivery of a tested end-to-end learning loop before expanding curriculum coverage.
- **Alternatives Considered:**
  - *Stubbing multiple incomplete practicals with placeholder screens:* Explicitly prohibited by PRD FR-01 ("The interface must not display incomplete practicals as functional or allow navigation to nonexistent activities").

---

## ADR-008: MVP Implementation Patterns — Shared `OptionList`, Word Meaning Feedback & Incorrect Answer Review

- **Date:** 2026-12-17
- **Status:** Implemented
- **Decision:**
  1. Extract a shared `OptionList` component (`src/components/activities/OptionList.jsx`) used by both `MultipleChoiceActivity` and `SentenceCompletionActivity`, backed by a shared `Activity.module.css`.
  2. Include `resultingMeaning` in `word-builder` questions and `exampleSentence` in all 20 `assignment` entries inside `src/content/practicals/practical-3.json` so students see both formed word meanings during practice and contextual examples in the 20-word assignment.
  3. Add a dedicated **Review Incorrect Answers** panel on `ResultView` powered by `scoring.js` (`incorrectItems`) so students can inspect every missed question, their submitted answer, the correct answer, and its explanation.
- **Reason:** Eliminates duplicate option-card UI logic, fulfills all MVP learning requirements without altering the pure engine/data separation, and gives diploma students actionable post-quiz review.
- **Alternatives Considered:**
  - *Duplicating option buttons inside each activity component:* Rejected to keep code clean and DRY.
  - *Showing only aggregate score numbers without per-question review:* Rejected because reviewing mistakes reinforces vocabulary retention.

---

## ADR-009: Phase 2 Supabase PostgreSQL Schema, RLS Isolation & Autonomous Identity

- **Date:** 2026-12-18
- **Status:** Implemented
- **Decision:**
  1. Connect the existing React + Vite frontend to Supabase project `lsxhooeuqvumyjahclpu` via `@supabase/supabase-js` using only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` (ignored via `.gitignore`).
  2. Model the database with 6 normalized tables (`profiles`, `practicals`, `practical_activities`, `practical_attempts`, `practical_submissions`, `teacher_evaluations`) supporting both Practical 3 (`7G502`) and Practical 8 (`7G602`) plus future practicals.
  3. Enforce authorization at the database layer via RLS policies, a `private.is_teacher()` security-definer helper in a non-exposed schema, `private.handle_new_user()` trigger forcing `'student'` on public signup, and `BEFORE UPDATE` triggers blocking client role escalation or student modification of marks/feedback.
  4. Update institutional branding to reflect an **autonomous college** (removing MSBTE affiliation claims while retaining `7G502` and `7G602` as syllabus course codes).
- **Reason:** Prevents client-side bypasses (role spoofing, cross-student data leaks, marks tampering) while preserving the existing Practical 3 frontend modules and keeping `localStorage` purely as a draft/offline fallback.
- **Alternatives Considered:**
  - *Reading role from `user_metadata` in JWT:* Rejected because `raw_user_meta_data` is user-editable and insecure for authorization.
  - *Separate duplicate tables for Practical 3 vs. Practical 8:* Rejected in favor of unified `practical_attempts` + `practical_submissions` (`jsonb` `response_data`) + `teacher_evaluations`, avoiding schema duplication when adding future practicals.

---

## ADR-010: Phase 3 Practical 3 Cloud Sync via `submitted` Status & Attempt Versioning

- **Date:** 2026-12-18
- **Status:** Implemented
- **Decision:**
  1. Persist every new Practical 3 run or retry as a sequential `attempt_number` in `public.practical_attempts` (preserving historical attempts without needing `DELETE` privileges), and save each answered question idempotently via `upsert` on `(attempt_id, activity_id)` in `public.practical_submissions`.
  2. Save finalized automatic Practical 3 attempts with `status = 'submitted'` (recording `auto_score`, `auto_max_score`, `percentage`, and `submitted_at`), displaying `Completed · Auto-scored (Complete)` on `StudentDashboardView` for `evaluation_type === 'automatic'` practicals.
  3. Clear local `vll_progress_v1` storage on logout so cross-user caching cannot occur on shared devices, while restoring cloud progress from Supabase on login.
- **Reason:** Complies with the database trigger `private.protect_attempt_evaluation()` (which restricts `status = 'evaluated'` and teacher mark fields strictly to teachers), keeps `localStorage` purely as a resilient session cache, and preserves full student attempt history.
- **Alternatives Considered:**
  - *Allowing students to write `status = 'evaluated'` directly:* Rejected because it weakens the separation between student submission and teacher evaluation triggers.
  - *Overwriting attempt #1 on restart:* Rejected because retaining attempt history supports tracking improvement across retries.

---

## ADR-011: Phase 4 Practical 8 Workspace, Scoped Copy-Paste Deterrent & Teacher Rubric Grading

- **Date:** 2026-12-19
- **Status:** Implemented
- **Decision:**
  1. Store Practical 8 (`7G602` – *Draft an E-mail Correctly*) intro, structure guide, etiquette rules, default rubric, and 4 workplace scenarios in `src/content/practicals/practical-8.json` and register it alongside Practical 3 in `src/content/registry.js`.
  2. Scope `createNoPasteHandlers()` (`src/utils/noPaste.js`) strictly to designated student composition fields (`Subject`, `Greeting`, `Email Body`, `Closing`), leaving `Recipient`, Auth/Profile inputs, Teacher search, and Teacher feedback fields completely unrestricted.
  3. Separate Practical 8 local draft storage (`vll_p8_drafts_v1`) from Practical 3 progress (`vll_progress_v1`) so working on Practical 8 never overwrites Practical 3 progress, and clear both on logout.
  4. Enable teachers (`TeacherDashboardView` + `TeacherReviewView`) to customize `practicals.rubric_config`, grade each of the 4 emails individually into `teacher_evaluations`, and publish final marks and feedback onto `practical_attempts`.
- **Reason:** Satisfies all Practical 8, Teacher Dashboard, and anti-copy-paste deterrent requirements cleanly without altering Practical 3's reducer or adding third-party dependencies.
- **Alternatives Considered:**
  - *Global document-level paste blocking:* Rejected because it breaks login/profile/search/teacher workflows and harms accessibility.
  - *Auto-grading email prose on the frontend:* Rejected per PRD/requirements — basic field validation explicitly notes it checks completeness/format only and does not evaluate writing quality.

---

## ADR-012: Official College-Branded UI Redesign & Unmodified Logo Integration

- **Date:** 2026-12-19
- **Status:** Implemented
- **Decision:**
  1. Place the original user-supplied college logo unmodified at `public/college-logo.png` and render it with `object-fit: contain` (preserving exact aspect ratio and colors) in `AppShell`, `AuthView`, and `index.html`.
  2. Adopt the Government Polytechnic, Chhatrapati Sambhajinagar navy/royal-blue palette (`#304785` navy, `#2455D6` royal blue, `#EAF1FF` light blue, `#F5F7FC` page background, `#17243B` primary text, `#D8DFEA` borders) in `src/styles/tokens.css` across all existing CSS Modules.
  3. Remove generic placeholder labels (`"Autonomous Diploma Engineering Institute"`, `"Autonomous College"`) from public-facing UI headers and badges while keeping syllabus course codes (`7G502`, `7G602`) intact in practical metadata and database records.
- **Reason:** Delivers a cohesive, official institutional portal appearance without altering any Supabase schema, authentication logic, RLS policies, or Practical 3/8 functionality.
- **Alternatives Considered:**
  - *Rebuilding with Tailwind CSS or a component library:* Rejected to preserve the existing CSS Modules architecture and avoid unnecessary dependencies.

---

## ADR-013: Batch Allocation, Submission Locking, Controlled Resubmission & Strict Role Separation

- **Date:** 2026-12-19
- **Status:** Implemented (Migration `20261219045000_batches_allocations_and_resubmission.sql`)
- **Decision:**
  1. Add `batches`, `teacher_batches`, `student_batches`, `coordinators`, and `resubmission_permissions` via an additive migration preserving `public.profiles` and all existing accounts, attempts, and evaluations.
  2. Scope teacher RLS policies via `private.teacher_owns_student()` and `private.is_coordinator()` so teachers access only their allocated batches and students, while coordinators manage batches and teacher/student allocations.
  3. Lock submitted/evaluated attempts via `private.protect_locked_attempt()` and `private.student_can_create_attempt()`; subsequent attempts require an active `resubmission_permissions` row granted by an authorized teacher (automatically consumed upon attempt creation via `private.consume_resubmission_on_attempt()`).
  4. Enforce strict role messages in `authService.signInWithRole()` (`"This account is registered as a Teacher. Please use Teacher Login."` / `"This account is registered as a Student. Please use Student Login."`), compact the Student Dashboard header, move profile editing to `ProfileView` (with read-only enrollment, branch, batch, and assigned teacher for students), and add a stable `Previous` / `Next` navigation bar in `ActivityRunnerView`.
- **Reason:** Prevents cross-teacher student access, prevents unlimited unapproved reattempts after submission, preserves full attempt/evaluation history, and streamlines both Student and Teacher workflows.
- **Alternatives Considered:**
  - *Hardcoding teacher emails or batch names in frontend code:* Rejected as insecure and unmaintainable.
  - *Overwriting submitted attempts on retry:* Rejected to preserve submission and evaluation history.

---

## ADR-014: Admin Role via Teacher Login, Secure Teacher Provisioning Edge Function & Pre-Enrollment Batch Linking

- **Date:** 2026-12-19
- **Status:** Implemented locally (Migration `20261219045000_batches_allocations_and_resubmission.sql` & Edge Function `admin-provision-teacher` require remote push/deploy)
- **Decision:**
  1. Introduce the trusted `'admin'` role in `public.profiles` (`role in ('student', 'teacher', 'admin')`) and `private.is_admin()` without creating a separate Admin Login page—Admins authenticate via the existing **Teacher Login** tab and are routed exclusively to `AdminDashboardView`, while ordinary teachers remain strictly scoped to their allocated batches in `TeacherDashboardView`.
  2. Provision teacher accounts through a dedicated Supabase Edge Function (`supabase/functions/admin-provision-teacher/index.ts`) that verifies the caller's JWT and `profiles.role === 'admin'` before using `SUPABASE_SERVICE_ROLE_KEY` server-side to create/invite Auth users.
  3. Add `public.student_enrollments` and `src/utils/enrollmentParser.js` so Admin can pre-enroll students via CSV or **Add Students Manually** (comma/tab-separated) with batch assignment; `private.handle_new_user()` automatically links registering students by `enrollment_number` and populates `student_batches` without exposing batch/teacher selection to students.
- **Reason:** Centralizes institutional administration securely without hardcoding credentials in frontend code, prevents ordinary teachers from modifying global allocations, and ensures students automatically inherit their assigned batch and teacher upon registration.
- **Alternatives Considered:**
  - *Creating a separate `/admin` login form or hardcoding Admin credentials in React:* Rejected for security and UX consistency.
  - *Allowing students to select their own batch/teacher during registration:* Rejected because allocations must be Admin-controlled and tamper-proof.
