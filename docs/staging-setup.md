# Staging Setup Guide — Virtual Language Lab V2

> **IMPORTANT:** Do NOT run these commands against the live V1 Supabase project (`lsxhooeuqvumyjahclpu`). Use a **new, separate staging Supabase project** (R5).

## 1. Create a Staging Supabase Project
1. Create a fresh project in the Supabase Dashboard (e.g., `vll-v2-staging`).
2. Under **Authentication → Providers → Email**:
   - Disable **Enable Sign Ups** (public self-registration must be off).
   - Enable **Confirm Email** (Admin creates users with `email_confirm: true`).

## 2. Apply Clean V2 Migrations
Link the CLI **only** to your staging project ref and push migrations:
```powershell
npx supabase link --project-ref <STAGING_PROJECT_REF>
npx supabase db push
```
*(Alternatively, execute migrations `20261220100100` through `20261220101900` in order in the staging SQL Editor.)*

## 3. Deploy Edge Functions & Secrets
```powershell
npx supabase secrets set ALLOWED_ORIGIN="http://localhost:5173,https://<YOUR_STAGING_PREVIEW>.netlify.app"
npx supabase functions deploy student-login --no-verify-jwt
npx supabase functions deploy complete-password-change
npx supabase functions deploy admin-create-user
npx supabase functions deploy admin-reset-password
npx supabase functions deploy admin-delete-user
```

## 4. Bootstrap First Admin Account (Staging Only)
1. In the staging Supabase Dashboard → **Authentication → Users → Add User**, create the initial Admin user with a strong temporary password and **Auto Confirm User** checked.
2. Insert the matching `public.profiles` row via the staging SQL Editor:
```sql
insert into public.profiles (id, role, email, full_name, is_active, must_change_password)
values ('<AUTH_USER_UUID>', 'admin', '<ADMIN_EMAIL>', 'System Administrator', true, true);
```
3. Log into the V2 app locally, complete the mandatory first-login password change, and begin creating academic years, batches, subjects, teachers, students, and practicals.

## 5. Configure Local Environment (For Staging Testing)
Point `.env.local` (or a separate staging env file) to the **staging** project:
```env
VITE_SUPABASE_URL=https://<STAGING_PROJECT_REF>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<STAGING_PUBLISHABLE_KEY>
```
Run `npm run dev` to test all workflows against staging.
