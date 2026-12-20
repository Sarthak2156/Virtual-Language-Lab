# Security — Virtual Language Lab (V2)

> **Status:** Phase 2 Threat Model & Controls Defined (See `docs/database-schema.md`)

## Enforced Security Controls
- **No public self-registration (R2):** Disabled in Supabase Auth settings; eliminates public signup-trigger attack surface.
- **Password handling (R6):**
  - Stored exclusively in Supabase Auth; never in plaintext tables, audit logs, or responses.
  - Min 8 characters with strong complexity (exact rule pending S6 sign-off).
  - Admin sets/resets temporary passwords via Edge Functions and can **never** retrieve existing passwords.
  - Mandatory first-login password change applies to newly provisioned **Admin, Teacher, and Student** accounts.
  - Enforced server-side via `complete-password-change` (updates Auth first, clears `must_change_password` only on success) **and** at the database layer via `private.is_active_and_password_current()` (pending S2 sign-off).
- **Provisioning consistency:** `admin-create-user` verifies caller is active Admin with current password, creates Auth user + profile (+ initial batch for students), and deletes the newly created Auth user immediately if any subsequent step fails.
- **Least privilege & RLS isolation:**
  - RLS enabled on every exposed application table.
  - Students cannot read other students' data, unpublished evaluations, or `practical_activities.answer_key_json`.
  - Teachers are scoped strictly to active `teacher_subject_assignments` matching `(batch_id, subject_id)`.
  - `BEFORE UPDATE` triggers prevent client tampering with `role`, `is_active`, `enrollment_number`, `must_change_password`, `password_changed_at`, or evaluation identity fields.
- **Tamper-resistant audit logging:** `audit_logs` is append-only (no client INSERT/UPDATE/DELETE) and never stores passwords or tokens.
- **Secrets & CORS hygiene:** No `service_role` keys in frontend/`VITE_*`/Git; `.env.local` untouched; Edge Functions enforce explicit origin allowlists.

## Threat Matrix Summary
| Threat | Mitigation |
| :--- | :--- |
| Bypassing mandatory password change via direct RPC/PostgREST | No client-callable flag-clearing RPC; RLS blocks academic tables while `must_change_password = true` (S2) |
| Student reading answer keys for objective practicals | Safe column-restricted view excludes `answer_key_json`; auto-grading runs server-side |
| Teacher accessing unallocated batch/subject | RLS joins active `teacher_subject_assignments` on `(batch_id, subject_id)` |
| Student viewing unpublished marks/feedback | RLS requires `evaluations.is_published = true` for students |
| Orphan Auth user after failed account creation | `admin-create-user` deletes newly created Auth user on profile/batch failure |
| Duplicate concurrent draft attempts / resubmission reuse | Partial unique index (S4) + atomic single-use `resubmission_permissions` consumption |
| Unauthorized Admin password reset / account creation | Edge Function verifies JWT + active `admin` profile + `must_change_password = false` |

## Pending Security Decisions (See `docs/decision.md`)
- **S1:** Synthetic Auth email format for student enrollment-number login.
- **S2:** RLS blocking of academic tables while `must_change_password = true`.
- **S5:** Audit log read access scope (Admin-only recommended).
- **S6:** Exact password complexity rule.
- **S7:** Separate Supabase staging project vs. local Docker stack.
