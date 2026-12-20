# Testing Strategy & Executed Verification Log

**Project:** Syllabus-Based Virtual Language Lab  
**Current Phase:** Phase 4 – Practical 8, Copy-Paste Deterrent & Teacher Dashboard Complete  
**Source of Truth:** [prd.md](./prd.md) & [architecture.md](./architecture.md)

---

## 1. Testing Strategy

1. **Unit Tests (`tests/unit/`, Vitest):**
   - `engine.test.js`: Pure validation, normalization, scoring, performance tier boundaries, progress bounds, `labReducer`, `localStorage` corruption/bounds safety, and Practical 3 20-word assignment integrity.
   - `authService.test.js`: Student signup role-omission safety, cross-role login blocking (`student` blocked from Teacher Login, `teacher` blocked from Student Login), profile update role-injection prevention.
   - `practicalService.test.js`: Supabase query/insert/upsert/update operations for `fetchStudentDashboardData`, `createPracticalAttempt`, `updatePracticalAttemptProgress`, `saveObjectiveSubmission`, `completePracticalAttempt`, and `mapAttemptToLabState`.
   - `emailAndNoPaste.test.js`: Practical 8 `validateEmailDraft`, `calculateRubricTotal`, and `createNoPasteHandlers` (paste/copy/cut/context-menu/Ctrl+V/Cmd+V blocked with exact notice while normal keys and Backspace work).
2. **Component & Flow Tests (`tests/components/`, Vitest + React Testing Library in `jsdom`):**
   - `AppFlow.test.jsx`: Full Practical 3 navigation, all 4 question types, 20-word assignment filters, score & incorrect-answer review, confirmed restart (Escape + Cancel + Confirm), `localStorage` persistence/clamping, and empty-state fallbacks.
   - `AuthFlow.test.jsx`: Unauthenticated Auth tabs, autonomous college wording (no MSBTE claims), and authenticated Teacher Dashboard routing.
   - `StudentDashboardFlow.test.jsx`: Full end-to-end simulated Supabase journey — Student registration, Dashboard (`7G502` & `7G602`), starting Practical 3, submitting all 16 answers, finalizing attempt, logging out (clearing `localStorage`), logging back in, and verifying saved score/status/result restore from Supabase.
   - `Practical8AndTeacherFlow.test.jsx`: Practical 8 guide/etiquette, copy-paste deterrent on Subject/Greeting/Body/Closing, 4-email validation and submission, Teacher Dashboard search/pending filter, separate 4-email rubric grading (with unrestricted paste on teacher feedback), and publishing marks & feedback.
3. **Database & RLS Verification (Supabase Postgres via `execute_sql` & `get_advisors`):**
   - Verified signup trigger forces `role = 'student'` even when `raw_user_meta_data` attempts `"role": "teacher"`.
   - Verified `anon` role is blocked from `public.profiles`.
   - Verified Student A cannot read Student B's profile, attempts, or submissions, cannot escalate `role` to `'teacher'`, cannot set `teacher_marks` or `status = 'evaluated'`, and cannot read unpublished `teacher_evaluations`.
   - Verified Teacher role reads all student profiles and publishes `teacher_evaluations` visible only to the target student.
4. **Deferred Browser E2E Tests:**
   - Dedicated real-browser Playwright viewport tests (`320px`–`1280px`) are not yet installed in `package.json`; an ad-hoc headless Chrome mobile check is planned once dashboards and Practical 8 UI are built.

---

## 2. Executed Test Results (Current Run)

- **Vitest (`npm test`):** Passed **14 test files / 82 tests** (all mocked/unit/static — NOT live Supabase RLS/Edge Function tests): `migrationSecurity.test.js`: 16, `adminProvisionTeacher.test.js`: 13, `passwordSetupSecurity.test.js`: 6, `enrollmentParser.test.js`: 4, `authService.test.js`: 8, `edgeFunctionError.test.js`: 3, `practicalService.test.js`: 3, `emailAndNoPaste.test.js`: 3, `engine.test.js`: 11, `AuthFlow.test.jsx`: 5, `ProfileAndAdminWorkflow.test.jsx`: 3, `StudentDashboardFlow.test.jsx`: 1, `AppFlow.test.jsx`: 4, `Practical8AndTeacherFlow.test.jsx`: 2.
- **Production Build (`npm run build`):** Passed cleanly (`131` modules bundled into `dist/`).
- **Hosted Supabase Migration & Edge Function (`20261219060000_corrected_admin_batches_enrollments_rls.sql` & `supabase/functions/admin-provision-teacher/index.ts`):** Authored locally and **NOT** applied/deployed to live Supabase (`lsxhooeuqvumyjahclpu`). Live RLS, trigger execution, and Edge Function tests remain pending manual execution.
- **Supabase Security Advisors (`get_advisors`):** Zero security warnings on all 6 custom tables, RLS policies, triggers, and `private.is_teacher()`.
- **Postgres RLS Transaction Test (`execute_sql`):** Passed all student/teacher/anon isolation assertions cleanly inside a rolled-back transaction.

---

## 3. Instructions to Run Tests

```powershell
# Run all Vitest unit and React component tests once
npm test

# Run Vitest in watch mode during development
npm run test:watch

# Build production bundle
npm run build
```
