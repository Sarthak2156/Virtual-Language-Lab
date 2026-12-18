# Project Rules & Engineering Standards

**Project:** Syllabus-Based Virtual Language Lab  
**Scope:** MVP v1.0 (Practical 3: Prefix and Suffix Vocabulary Builder)  
**Source of Truth:** [prd.md](./prd.md)

---

## 1. Coding Standards

### 1.1 JavaScript & Language Rules
- Use modern **JavaScript (ES2022+ / JSX)** with clean ES module imports/exports.
- Document data shapes and engine function signatures using concise **JSDoc** comments (`@param`, `@returns`, `@typedef`) for clarity.
- Prefer `const` over `let`; never use `var`.
- Prefer pure, deterministic functions for answer validation, text normalization, score calculation, and progress computation.

### 1.2 Component & Module Hygiene
- **Keep components small and focused:** One primary responsibility per component file.
- **No duplicated logic:** Shared validation, normalization, or feedback rendering must live in reusable helpers or shared components.
- **Strict layer separation:**
  - `src/content/` holds local JSON/JS syllabus data only (no JSX, no React hooks, no DOM logic).
  - `src/engine/` holds pure JavaScript assessment/validation/scoring/storage logic (no React/UI imports).
  - `src/components/` and `src/views/` hold presentation and UI interaction only (no hardcoded Practical 3 word lists, questions, or answer keys).
- **Early returns & shallow nesting:** Handle guard clauses (e.g., empty input, already submitted, missing practical) cleanly at the top of functions.
- **Documentation & comments:** Add concise JSDoc comments on exported helpers, engine functions, and non-obvious business rules (comment *why*, not *what*).

### 1.3 Naming & File Conventions
- React components & CSS Modules: `PascalCase` (e.g., `WordBuilderActivity.jsx`, `WordBuilderActivity.module.css`).
- Engine utilities, state modules, and content files: `camelCase` or `kebab-case` consistently (e.g., `scoring.js`, `practical-3.json`).
- Boolean props and state variables: prefix with `is`, `has`, `can`, or `should` (e.g., `isSubmitted`, `isCorrect`, `hasCompleted`).

---

## 2. Design & UI Standards

- **Mobile-First CSS:** Author base styles for narrow smartphone viewports (320px–390px) first, then enhance via `min-width` media queries for tablet (`>= 768px`) and desktop (`>= 1024px`).
- **Zero Horizontal Scroll:** No view or component may cause horizontal page overflow under normal usage on mobile (`scrollWidth <= innerWidth`).
- **Touch-Friendly Controls:** Interactive buttons, option cards, affix chips, and navigation controls must meet a minimum tap target size of **44px × 44px**.
- **Accessible Color + Non-Color Cues:** Never communicate correctness, errors, or status using color alone; always pair color with clear text labels and icons (e.g., `✓ Correct`, `✕ Incorrect`).
- **Design Tokens Only:** Use CSS custom properties defined in `src/styles/tokens.css` rather than scattered hardcoded hex colors or arbitrary spacing values.
- **Readable Copy:** Keep instructions brief, clear, and free of unnecessary jargon for diploma engineering students.

---

## 3. Security, Privacy & Database Access Rules

Aligned with [prd.md](./prd.md) **NFR-07** and **Section 16**:
- **Zero Secret Exposure:** Never commit `.env.local` or embed `service_role` / `sb_secret_...` keys in frontend files. Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` may be used in the browser.
- **No Manual Password Storage:** Authentication is delegated exclusively to Supabase Auth.
- **Role & Privilege Isolation (RLS):**
  - Public registration (`supabase.auth.signUp`) always provisions `role = 'student'` via database trigger `private.handle_new_user()`, ignoring any frontend-supplied role.
  - Teacher accounts are provisioned only via Supabase Admin / SQL Editor.
  - Students can read/update only their own permitted profile fields, attempts, and submissions (`(select auth.uid()) = student_id`), and cannot modify `role`, `teacher_marks`, `teacher_feedback`, or `teacher_evaluations`.
  - Unauthenticated (`anon`) requests have zero access to `profiles`, `practicals`, `practical_activities`, `practical_attempts`, `practical_submissions`, or `teacher_evaluations`.
- **Copy-Paste Deterrent Rules & Limitations:**
  - Paste, cut, copy, context-menu paste, and `Ctrl+V` / `Ctrl+Shift+V` / `Cmd+V` restrictions apply **only** to designated student manual composition fields (Practical 8 email Subject, Greeting, Body, Closing, and future descriptive writing fields).
  - Never block paste on login, registration, profile, search, or teacher evaluation/feedback fields.
  - **Limitation:** Client-side paste restrictions are only an educational deterrent to encourage independent writing; they cannot guarantee academic honesty against browser extensions, devtools, or external tools. Do not add invasive clipboard surveillance or background keyloggers.
- **No Dangerous HTML Injection:** Never use `dangerouslySetInnerHTML`, `eval`, or `new Function`. Render all content safely via React JSX.

---

## 4. Scope Restrictions

Aligned with [prd.md](./prd.md) **Section 9 & Section 16**:
- **Two Initial Practicals Only:** Only **Practical 3 (7G502)** and **Practical 8 (7G602)** are in scope for the demonstrable release (implemented incrementally by phase). Do not add other syllabus practicals yet.
- **Institutional Identity:** Describe the institution as an **autonomous college**; never claim affiliation, approval, or certification by MSBTE or any external organization. Use the original supplied college logo without redrawing, recoloring, or distorting it.
- **Excluded Categories (Must Not Be Implemented Yet):**
  - AI features (chatbots, tutors, AI question generation, AI grammar/pronunciation evaluation).
  - Advanced Audio/Video Lab features (speech recording, listening tests, video lessons, peer chat).
  - Gamification/Commercial features (payments, subscriptions, leaderboards, social feeds).

---

## 5. Protected Elements (Do Not Change Without Approval)

The following elements require explicit user approval before modification:
1. **PRD Requirements & Acceptance Criteria** in [prd.md](./prd.md).
2. **Core Technology Stack** (React + Vite + JavaScript, CSS Modules + CSS custom properties, `localStorage` persistence, Vitest + RTL + Playwright).
3. **Scoring & Progress Rules:**
   - 1 point per correctly answered scored question.
   - 0 points for incorrect or unanswered questions; no negative marking.
   - Introductory reading and the 20-word assignment reference section are **not** scored as quiz questions.
   - A scored question cannot be re-submitted to gain duplicate points.
4. **Data Schemas** for practicals, activities, and assessments once finalized in [architecture.md](./architecture.md).
5. **Mandatory 20-Word Assignment** constraint (must contain exactly 20 valid syllabus-aligned words).
6. **Project Folder Boundaries** (`content/`, `engine/`, `state/`, `components/`, `views/`).

---

## 6. Dependency Policy (Avoid Unnecessary Dependencies)

- **Zero Unapproved Packages:** Do not install new npm packages without clear justification and user approval.
- **Forbidden Bloat for MVP:**
  - Do **not** install Redux, Zustand, MobX, or React Query (React `useReducer` + Context is sufficient).
  - Do **not** install heavy UI frameworks (Material UI, Ant Design, Chakra UI, Bootstrap, Tailwind CSS—CSS Modules + tokens are approved).
  - Do **not** install React Router unless multi-URL deep-linking becomes an explicit requirement (step/view state suffices for MVP).
  - Do **not** install icon packs with huge bundles when lightweight inline SVGs cover the handful of needed UI icons (`✓`, `✕`, arrows, progress/book icons).
- **Approved Dependencies Only:**
  - Runtime: `react`, `react-dom`, `@supabase/supabase-js`.
  - Dev/Build/Test: `vite`, `@vitejs/plugin-react`, `supabase`, `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `jsdom`.

---

## 7. Anti-Overengineering Policy (No Unnecessary Features)

- **Strictly YAGNI:** Build only what is required by [prd.md](./prd.md) FR-01 through FR-14 plus `localStorage` progress saving for Practical 3.
- Do not add dark mode toggles, sound effects, confetti animations, timers/countdowns, backend sync, or printable PDF exports unless explicitly requested and approved.
- Keep the 20-word assignment distinct from interactive assessment questions as specified in FR-08.
- Prefer clarity and reliability over clever abstractions.
