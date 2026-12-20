# Project Rules — Virtual Language Lab (V2)

## Safety & Data Protection
- Never delete the Supabase project, drop tables, delete Auth users, remove database records, or reset the live database without explicit approval.
- Never overwrite the live Netlify deployment until V2 is tested and approved.
- Never force-push or delete the remote `main` branch.
- Preserve `.env.local` untouched and never commit, print, or expose secrets.
- Never place Supabase `service_role` keys in frontend code or `VITE_*` variables.

## Architecture & Code Standards
- Use React, Vite, JavaScript, React Router, Supabase (Auth, PostgreSQL, RLS, Edge Functions), and Netlify-compatible configuration.
- Keep authentication, privileged operations, business logic, and UI components cleanly separated.
- Enforce authorization on the server/database via verified identity, role checks, and RLS — never frontend-only checks.
- Store passwords exclusively in Supabase Auth (never plaintext in app tables or logs).
- Avoid unnecessary dependencies and speculative code.
- Do not blindly copy legacy V1 authentication, RLS policies, Edge Functions, or state management into V2.
- Keep all changes modular, readable, and responsive for desktop, tablet, and mobile.
