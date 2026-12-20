# Product Requirements Document — Virtual Language Lab (V2)

> **Status:** Phase 1 Approved — Ready for Phase 2 Schema Review  
> **Branch:** `rebuild/v2-clean` (V1 archived at `legacy/v1-backup` / `v1-legacy-snapshot`)  
> **Institution:** Government Polytechnic, Chhatrapati Sambhajinagar

---

## 1. Purpose & Vision
Virtual Language Lab (V2) is a web-based practical-learning and assessment platform for college students. It replaces the fragmented legacy V1 implementation with a clean, modular, secure, RLS-first system built on React, Vite, JavaScript, React Router, and Supabase (Auth, PostgreSQL, Row Level Security, Edge Functions), hosted on Netlify.

## 2. Roles
1. **Admin** — Full platform administration: accounts, password resets, batches, subjects, teacher–batch–subject assignments, practical management, enrollment/allocation, monitoring, notifications, and audit/security administration.
2. **Teacher** — Instructional and evaluation role scoped strictly to assigned batches and subjects: view students, monitor practicals, review submissions, award marks and feedback, handle resubmissions, and track progress.
3. **Student** — Learner role scoped strictly to their own profile, batch, subjects, and practicals: view instructions and content, start/save/submit work, view marks and feedback, resubmit when allowed, and track progress.

---

## 3. Confirmed Functional Requirements

### 3.1 Authentication, Provisioning & Password Lifecycle
1. Admin manually creates Teacher and Student accounts.
2. Admin sets an initial temporary password during account creation.
3. Teacher and Student **must** change their temporary password on first login.
4. Password change must be verified securely on the server (never cleared by client-only state or unverified RPCs).
5. Passwords must **never** be stored as plaintext in application tables or logs — only in Supabase Auth.
6. Admin can reset a user's password by setting a new temporary password, and can never retrieve an existing password.
7. Account creation and profile creation must remain consistent; failed provisioning must not leave partial or incorrectly assigned accounts.
8. Authentication errors must be logged safely (no secrets/credentials) and shown with clear, user-friendly messages.

### 3.2 Academic Structure & Allocation
1. Admin manages **batches**, **subjects**, and **student batch enrollments**.
2. Teachers may be assigned to **multiple batches** and **multiple subjects**, including different subjects across different batches (no one-teacher-per-batch limitation).
3. Duplicate or conflicting teacher allocation records must be prevented.
4. Students access only practicals and activities assigned to their batch and subject.

### 3.3 Practicals, Submissions & Evaluation (Data-Driven Practical System)
1. **Zero hardcoding:** Practical 3, Practical 8, or any specific practical must never be hardcoded into React components, routing, grading logic, or dashboard workflows.
2. **Database-driven authoring:** Admin creates, edits, validates, versions, publishes, and assigns practicals using stored definitions and configurable activities/questions.
3. **Zero-code additions:** Adding a new practical using already-supported activity types must not require changes to frontend code, backend code, or database schema.
4. **Generic engine & grading:** A single generic Practical Engine renders all practicals from stored configuration, and a single generic submission/evaluation system handles all practicals (server-side auto-grading for objective activities; teacher evaluation for written activities).
5. **Immutable versioning:** Practical definitions are validated before publishing. Published versions are immutable/snapshotted so later edits create a new version without corrupting historical attempts, responses, or results.
6. **Hidden grading keys:** Students must never receive correct answers, hidden answer keys, or private grading configuration.
7. **Extensible activity types:** New activity types can be added as isolated extensions to the Practical Engine without rewriting existing activity types or the application.
8. **Regression safety:** Adding new practicals must not break existing practicals, attempts, marks, feedback, or dashboards.
9. Students can view instructions and content, start, save drafts, and manually submit practical work; teachers review submissions and provide marks/feedback; controlled resubmissions are supported.

### 3.4 Dashboards, Notifications & Security
1. Admin, Teacher, and Student each have dedicated dashboards showing **only authorized information**.
2. In-platform notifications keep users informed of relevant events (delivery channel pending approval; see Section 6).
3. Access control is enforced through verified identity, trusted database role checks, and PostgreSQL RLS policies.
4. Privileged operations (account creation, password reset, server-verified password change) run exclusively in secure Supabase Edge Functions.
5. UI must be modular, maintainable, and responsive across desktop, tablet, and mobile.
6. Legacy V1 authentication, RLS policies, Edge Functions, and state logic must not be reused blindly.

---

## 4. Role-Wise Functional Requirements

### 4.1 Admin
- **Login & Session:** Secure login, session restoration, logout.
- **Dashboard:** High-level summary of users, batches, subjects, assignments, practicals, submissions, and evaluation status.
- **Teacher Account Management:** Create Teacher account with initial temporary password, view/search/filter, edit details, activate/deactivate.
- **Student Account Management:** Create Student account with initial temporary password, view/search/filter, edit permitted details, activate/deactivate.
- **Initial Password Assignment & Recovery:** Set initial temporary password at creation; reset a user's password by setting a new temporary password (forcing password change on next login); handle recovery administration without viewing existing passwords.
- **Batch Management:** Create, edit, list, activate/deactivate batches.
- **Subject Management:** Create, edit, list, activate/deactivate subjects.
- **Teacher–Batch–Subject Assignment:** Assign/unassign teachers to any combination of batches and subjects; prevent duplicates.
- **Student Enrollment & Batch Allocation:** Enroll students and assign/reassign them to batches.
- **Practical Management:** Create, edit, publish/unpublish, and assign practicals to batches/subjects.
- **Monitoring:** View submission monitoring and evaluation monitoring across batches and subjects.
- **Notifications & System Settings:** Manage notifications and approved system configuration.
- **Audit / Security Administration:** View safe audit logs for privileged actions (account creation, resets, role/status changes).

### 4.2 Teacher
- **Login & Mandatory Password Change:** Login with temporary password; blocked from dashboard until password is changed and verified on the server.
- **Dashboard:** Summary of assigned batches, assigned subjects, pending evaluations, and recent submissions.
- **Assigned Batches & Subjects:** View only batches and subjects allocated to the teacher.
- **Student Lists:** View students belonging to allocated batches only.
- **Assigned Practicals & Activities:** View practicals/activities mapped to assigned batch + subject pairs.
- **Submission Viewing:** View student submissions and attempt history for assigned batches/subjects only.
- **Marks & Feedback:** Award marks and write feedback on submissions; save and publish evaluations.
- **Resubmission Handling:** Review/grant controlled resubmissions where permitted.
- **Student Progress Tracking:** Track completion, submission status, and scores per batch/subject/student.
- **Notifications:** View relevant notifications (new submissions, admin updates, password resets).
- **Profile & Password Management:** View/update permitted profile fields and change password voluntarily.

### 4.3 Student
- **Login & Mandatory Password Change:** Login with temporary password; blocked from dashboard until password is changed and verified on the server.
- **Profile Completion (if required):** Complete any required profile fields after password setup (final mandatory fields pending approval).
- **Dashboard:** Overview of assigned batch, subjects, pending/completed practicals, scores, and notifications.
- **Assigned Batch & Subjects:** View own assigned batch and enrolled subjects.
- **Practical / Activity List:** View only practicals/activities assigned to own batch and subjects.
- **Instructions & Content:** Read practical instructions, objectives, and learning content.
- **Start, Save & Submit Work:** Start a practical, save draft/in-progress work, and submit final work.
- **Results & Feedback:** View own marks, teacher feedback, and evaluation status.
- **Resubmit When Allowed:** Re-attempt/resubmit only when a controlled resubmission is permitted.
- **Progress Tracking:** Track own practical completion and scores.
- **Notifications:** View relevant notifications (new practicals, evaluations published, resubmissions allowed).
- **Profile & Password Management:** View/update permitted profile fields and change password voluntarily.

---

## 5. Non-Functional Requirements
- **Security:** RLS-first authorization, server-side Edge Functions for privileged actions, no secrets in frontend/Git, safe error messages and logging.
- **Reliability:** Atomic/consistent account provisioning with cleanup on failure; clear loading, empty, and error states.
- **Responsiveness:** Usable across desktop, tablet, and mobile viewports.
- **Maintainability:** React Router + feature-based modules + reusable UI components + up-to-date docs.
- **Accessibility:** Keyboard navigable, clear contrast, proper labels and form feedback.

---

## 6. Approved Policy Highlights (Phase 1 Finalized)
All Phase 1 open decisions (**R1–R11** and **A1–A5**) are **APPROVED** and recorded in [decision.md](file:///c:/Users/sabod/OneDrive/Desktop/Virtual-Language-Lab/docs/decision.md):
- **Login & Accounts (R1–R3, A1–A2):** Student login uses enrollment number (email optional); Teacher/Admin login uses required email. Account creation is Admin-only (public self-registration disabled). CSV bulk import is deferred. Admin creates essential student details (no mandatory profile-completion screen initially). Newly provisioned Admin, Teacher, and Student accounts must all change their temporary password on first login. Admin recovery uses the secure authorized-owner/Supabase recovery process.
- **Batches & Allocations (R4, A3–A5):** Each student belongs to exactly one active batch at a time (transfers preserve history). A teacher may teach multiple batches and multiple subjects; each `(batch, subject)` allocation has exactly one assigned teacher (`UNIQUE (batch_id, subject_id)`). Admin creates and publishes practicals; Teachers evaluate assigned practicals and manage student submissions. Deactivated users and batches retain academic history indefinitely (soft deactivation).
- **Practicals, Submissions & Grading (R6–R11):** Min 8-char strong password policy. In-app notifications only for V2 launch. Support objective auto-graded and written teacher-graded practicals. Draft save + manual submit + optional due date (late allowed and flagged). One controlled resubmission granted by assigned Teacher or Admin (all previous attempts retained). Evaluation supports marks, feedback, draft save, publish toggle, and optional activity-level rubric.
- **Staging-First (R5):** Build and validate V2 against a clean separate staging/test database; live database untouched until future cutover decision.

*Remaining Phase 2 schema/security decisions (**S1–S7**) are tracked in [decision.md](file:///c:/Users/sabod/OneDrive/Desktop/Virtual-Language-Lab/docs/decision.md).*
