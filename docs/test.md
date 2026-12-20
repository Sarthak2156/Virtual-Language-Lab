# Testing Strategy — Virtual Language Lab (V2)

> **Status:** Phase 2 Test Plan Defined — No V2 Tests Written Yet (Phase 5)

## 1. Unit Tests
- Validation helpers (password policy, enrollment number/email normalization, marks range).
- Objective auto-grading logic and late-submission flag calculation.
- Domain helpers and formatting utilities.

## 2. Database Constraint & Integrity Tests (Clean Staging DB)
- Reject duplicate student `enrollment_number` (case-insensitive) and duplicate non-null `email`.
- Reject `teacher`/`admin` profile with `NULL` or blank email; allow `student` with `NULL` email.
- Reject two active `student_batch_memberships` for the same student; allow historical inactive rows.
- Reject two active `teacher_subject_assignments` for the same `(batch_id, subject_id)`; allow one teacher across multiple batches and subjects.
- Reject duplicate `in_progress` attempts for the same `(student_id, practical_assignment_id)` (S4).
- Reject `evaluations.total_marks > max_marks` and `practical_assignments` with mismatched `subject_id`.

## 3. RLS & Security Tests (Real Staging JWTs)
- Student A cannot read/modify Student B's profile, batch membership, attempts, responses, evaluations, or notifications.
- Students cannot read `practical_activities.answer_key_json` or unpublished `evaluations`.
- Teacher A cannot read/grade students or submissions outside active `(batch_id, subject_id)` assignments.
- Users with `must_change_password = true` (Admin, Teacher, Student) are blocked from academic tables until password change completes server-side (S2).
- Deactivated users (`is_active = false`) are blocked even with a valid JWT.
- Non-Admin callers receive `403` on `admin-create-user` and `admin-reset-password`.
- Client cannot `INSERT`/`UPDATE`/`DELETE` `audit_logs` or tamper with protected profile/evaluation columns.

## 4. Provisioning & Workflow Integration Tests
- Admin creates Admin/Teacher/Student with temporary password → `must_change_password = true`.
- Simulated profile/batch insert failure triggers Auth user cleanup (zero orphan users).
- First-login password change updates Auth first and clears flag only on success.
- Admin resets password → old password fails, temp password forces change on next login, old password never retrievable.
- Student batch transfer closes old membership and preserves `student_attempts.batch_id_snapshot`.
- Draft save → manual submit (with and without late flag) → teacher draft eval (hidden) → publish (visible to student).
- One-time resubmission permission creates Attempt #2, preserves Attempt #1 + evaluation, and cannot be reused.

## 5. Data-Driven Practical Engine & Regression Tests
- Create and publish a **new practical** (using existing activity types) solely via database records — verify it renders, saves drafts, submits, auto-grades (objective) or awaits teacher grading (written), and appears on dashboards with **zero code/route changes**.
- Verify publishing fails when: zero activities exist, `SUM(activity.max_marks) != version.max_marks`, or an objective activity lacks a valid `answer_key_json`.
- Verify editing a published practical creates `version_number = 2` (`draft`) and **cannot** modify `version_number = 1` or corrupt historical `student_attempts`, `attempt_responses`, or `evaluations` pinned to `v1`.
- Verify adding an isolated mock activity type to the registry does not affect any existing activity types or practicals.
- Verify students can never query `answer_key_json` or private grading config across any practical version.

## Current State
No V2 tests have been written or executed yet. V1 tests remain archived on `legacy/v1-backup` / `v1-legacy-snapshot`.
