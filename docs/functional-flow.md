# Functional Flow — Virtual Language Lab (V2)

> **Status:** Phase 1 Approved — Aligned with `docs/decision.md` (No Code / No SQL Yet)

This document maps the approved end-to-end functional flows for all three roles and shared lifecycles. Remaining Phase 2 technical decisions (**S1–S7**) are tracked in [decision.md](file:///c:/Users/sabod/OneDrive/Desktop/Virtual-Language-Lab/docs/decision.md).

---

## 1. Common Authentication & Account Lifecycle

```text
Admin creates account (with initial temp password)
  └─> Auth user + Profile created consistently (rollback on failure)
        └─> must_change_password = true, status = active
              └─> User logs in with credentials
                    ├─> Invalid credentials / inactive account -> Safe error message
                    └─> Valid login:
                          ├─> must_change_password = true
                          │     └─> Forced First-Login Password Change Screen
                          │           └─> Server verifies new password, updates Auth,
                          │               clears flag ONLY after Auth update succeeds
                          │                 └─> Profile Completion (if required) [TBD]
                          │                       └─> Role Dashboard
                          └─> must_change_password = false
                                └─> Role Dashboard (Admin / Teacher / Student)
```

### Password Reset / Recovery Flow
```text
User forgets password (or Admin initiates reset)
  └─> Reset request submitted [TBD: in-app request vs. direct contact]
        └─> Admin verifies identity & triggers server-side reset
              └─> Edge Function sets new temporary password in Supabase Auth
              └─> Sets password_reset_required / must_change_password = true
              └─> Records safe audit event (no password stored or logged)
              └─> Admin communicates temporary password securely out-of-band [TBD]
                    └─> User logs in -> Forced Password Change before dashboard access
```

### Deactivation / Session Enforcement
- Admin can deactivate a Teacher or Student account.
- Deactivated users cannot log in and are blocked by server/RLS checks even if they hold an older session.
- Logout clears the active Supabase session and local client state, redirecting to the login screen.

---

## 2. Admin Workflow

1. **Login & Dashboard**
   - Admin logs in -> lands on Admin Dashboard showing summary metrics (users by role, active batches/subjects, allocations, published practicals, pending evaluations, pending reset requests **[TBD]**).
2. **Teacher Account Creation & Management**
   - Admin opens Teachers -> Create Teacher -> enters details (name, email, department, designation) and initial temporary password.
   - Server-side Edge Function validates caller is an active Admin, creates Auth user + profile consistently (cleans up on failure), marks `must_change_password = true`.
   - Admin can view, search, filter, edit details, activate/deactivate, or reset password.
3. **Student Account Creation & Management**
   - Admin creates **Student** manually with essential details (enrollment number, full name, optional email, active batch) and initial temporary password (CSV bulk import deferred per R3; no mandatory student profile-completion screen initially per A2).
   - Server-side Edge Function creates Auth user + profile + batch membership consistently (cleans up on failure), marks `must_change_password = true`.
   - Admin can view, search, filter, edit details, transfer batch (preserving history per A4), activate/deactivate (soft deactivation per A5), or reset password.
4. **Password Reset & Account Recovery**
   - Admin opens Recovery / Reset Requests **[TBD]** or selects a user -> enters/generates a new temporary password -> server updates Auth and sets forced-change flag.
   - Admin can never view an existing password.
5. **Batch Management**
   - Create, edit, list, and activate/deactivate batches (name, branch/department, semester, academic year).
6. **Subject Management**
   - Create, edit, list, and activate/deactivate subjects (subject code, name, semester/department).
7. **Teacher–Batch–Subject Assignment**
   - Assign a teacher to a `(batch, subject)` pair.
   - One teacher can hold multiple batches and multiple subjects; each `(batch, subject)` pair has **exactly one** assigned teacher (`UNIQUE (batch_id, subject_id)` per R4). Duplicate allocations are blocked.
8. **Student Enrollment & Batch Allocation**
   - Assign or transfer a student to a batch; verify no conflicting duplicate active batch membership (one active batch per student unless approved otherwise).
9. **Practical Management**
   - Create practical (title, subject, instructions, activities/questions, max marks, optional deadline **[TBD]**).
   - Save as draft, edit, publish/unpublish, and assign to target batches/subjects.
10. **Submission & Evaluation Monitoring**
    - Read-only monitoring across all batches/subjects: submission counts, pending vs. evaluated, overdue **[TBD]**, teacher evaluation activity.
11. **Notifications & System Settings**
    - View/send system notices **[TBD]**; manage approved configuration settings.
12. **Audit / Security Administration**
    - View read-only audit trail of privileged actions (account creation, password resets, activation changes, role/allocation updates).

---

## 3. Teacher Workflow

1. **Login & Mandatory Password Change**
   - Logs in with temporary password -> redirected to server-enforced First-Login Password Change screen -> must succeed before accessing any Teacher route.
2. **Dashboard**
   - Displays only assigned batches, assigned subjects, assigned practical count, pending reviews, and recent notifications.
3. **Assigned Batches & Subjects**
   - Select an assigned batch -> view assigned subjects for that batch -> view student list for that batch only.
4. **Assigned Practicals & Activities**
   - View practicals assigned to the teacher's `(batch, subject)` pairs (read-only management unless Admin grants editing **[TBD]**).
5. **Submission Viewing**
   - Select practical -> view student submission status (not started, in progress, submitted, evaluated, resubmission requested/granted).
   - Open an individual student's submission and full attempt history.
6. **Marks & Feedback**
   - Enter marks (validated against max marks) and qualitative feedback.
   - Save draft evaluation **[TBD]** or finalize/publish evaluation so the student can view marks and feedback.
7. **Resubmission Handling**
   - Allow controlled resubmission for a student/practical (with reason/note **[TBD]**).
   - Previous submitted attempts and evaluations remain preserved as history.
8. **Student Progress Tracking**
   - View completion percentage, submission counts, and average/individual marks across assigned batches and subjects.
9. **Notifications, Profile & Password**
   - Read in-app notifications; view/update permitted profile fields; change password voluntarily anytime.

---

## 4. Student Workflow

1. **Login & Mandatory Password Change**
   - Logs in with temporary password -> forced First-Login Password Change screen -> server updates Auth and clears flag.
2. **Profile Completion (if required) [TBD]**
   - If required fields are missing (e.g., full name, department, optional email), complete profile before entering dashboard.
3. **Dashboard**
   - Shows assigned batch, enrolled subjects, pending/submitted/evaluated practicals, progress summary, and notifications.
4. **Assigned Batch & Subjects**
   - View own batch details, subjects, and assigned teacher(s).
5. **Practical / Activity List**
   - View only published practicals assigned to the student's batch and subjects, with status and deadline **[TBD]**.
6. **Instructions & Content**
   - Read practical objectives, instructions, examples, and learning content before starting.
7. **Start, Save & Submit Work**
   - Student **starts** a practical attempt -> saves drafts as needed -> **manually submits** final work (R9). If submitted after optional `due_at`, submission is accepted and marked `is_late = true`.
   - After submission, editing is locked unless a one-time controlled resubmission is granted (R10).
8. **View Results & Teacher Feedback**
   - Once evaluated and published, view marks, grading breakdown **[TBD]**, and teacher feedback.
9. **Resubmit When Allowed**
   - If a resubmission permission is active, start a new attempt preserving previous submission/evaluation history; permission is consumed once used.
10. **Progress Tracking, Notifications, Profile & Password**
    - Track overall completion and scores; view notifications; view/update permitted profile fields; change password voluntarily anytime.

---

## 5. Practical & Submission Lifecycle

```text
Admin creates Practical (Draft)
  └─> Admin publishes & assigns to Batch + Subject
        └─> Visible to assigned Teacher(s) & Students in that Batch
              └─> Student starts Attempt #1 (In Progress)
                    ├─> Student saves draft progress [TBD]
                    └─> Student submits Attempt #1 (Submitted — locked)
                          └─> Teacher reviews Submission
                                ├─> Teacher evaluates: Marks + Feedback (Evaluated / Published)
                                │     └─> Student views result
                                └─> Teacher / Admin grants Resubmission [TBD: who can grant]
                                      └─> Student starts Attempt #2 (previous attempt preserved)
                                            └─> Cycle repeats
```

---

## 6. Authorization Boundaries Matrix

| Resource / Action | Admin | Teacher | Student |
| :--- | :---: | :---: | :---: |
| Create / deactivate Teacher & Student accounts | Yes | No | No |
| Reset another user's password (temp password) | Yes | No | No |
| Retrieve/view any user's existing password | **No** | **No** | **No** |
| Change own password (first-login & voluntary) | Yes | Yes | Yes |
| Manage batches & subjects | Yes | No | No |
| Manage teacher–batch–subject allocations | Yes | No | No |
| Create / edit / publish practicals | Yes | No **[TBD]** | No |
| View batches & students | All | Assigned batches only | Own batch info only |
| View practicals | All | Assigned batch + subject only | Own batch + subject (published) only |
| Start / save / submit practical work | No | No | Own only (when open/allowed) |
| View submissions & attempt history | All | Assigned batch + subject only | Own only |
| Award marks & feedback | Monitor / override **[TBD]** | Assigned batch + subject only | No (view own published only) |
| Grant resubmission | Yes | Assigned batch + subject **[TBD]** | No |
| View audit logs | Yes | No | No |
| Bypass mandatory first-login password change | **No** | **No** | **No** |

*(All permissions will be enforced by PostgreSQL RLS and server-side Edge Functions — never by frontend checks alone.)*
