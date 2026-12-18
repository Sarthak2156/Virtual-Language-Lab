# Features & Roadmap Tracker

**Project:** Syllabus-Based Virtual Language Lab  
**Institution:** Autonomous Diploma Engineering College  
**Source of Truth:** [prd.md](./prd.md)

---

## 1. Current Features (Implemented & Verified)

1. **Practical 3 (`7G502` – Communication Skills): Formulate 20 Words Using Prefix and Suffix**
   - Home/Dashboard card, Concept Introduction, filterable Root Words Explorer, 16-question assessment (`word-builder`, `mcq`, `fill-in-blank`, `sentence-completion`), instant feedback, 20-word assignment reference view, automatic scoring, progress bar, Result summary with Incorrect Answer Review, confirmed Restart, Supabase attempt/submission sync, and `localStorage` fallback.
2. **Practical 8 (`7G602` – Professional Communication): Draft an E-mail Correctly**
   - Introduction to professional email writing, structure guide, ethics & etiquette rules, and 4 realistic workplace scenarios.
   - Structured email composer (`Recipient`, `Subject`, `Greeting`, `Email Body`, `Closing`) with draft saving (`localStorage` + Supabase), basic automatic field validation (clearly distinguished from writing quality grading), and final submission.
   - Reusable client-side copy-paste deterrent (`src/utils/noPaste.js`) on designated student writing fields (`Subject`, `Greeting`, `Email Body`, `Closing`) displaying `"Please type your answer manually. Copy-paste is disabled for this activity."` while keeping normal typing, backspace/delete, login/profile/search, and teacher feedback fields unrestricted.
   - Student display of published rubric breakdown, marks, and teacher feedback.
3. **Authentication, Security & Role Dashboards (Supabase + RLS)**
   - Student Registration, Student Login, Separate Teacher Login, Profile View/Edit, and Sign Out (`AuthContext`, `authService`, `AuthView`, `ProfileView`).
   - Responsive **Student Dashboard** (`StudentDashboardView`) with student info, subjects (`7G502`, `7G602`), Practical 3 & 8 progress, scores, attempt history, and teacher feedback.
   - Responsive **Teacher Dashboard & Review Portal** (`TeacherDashboardView`, `TeacherReviewView`, `teacherService`) supporting total registered students, student search, student details, pending vs. reviewed filters, configurable Practical 8 rubric criteria, per-email rubric scoring across all 4 emails, written feedback, and publishing results to students.

---

## 2. Completed Features Matrix

| ID | Deliverable | Verification Status |
| :--- | :--- | :--- |
| `DOC-01..03` | Governance, PRD, Architecture, Rules, Frontend Design, Decision, Test Docs | Updated & aligned through Phase 4 |
| `F-01..F-14` | Practical 3 (`7G502`) Learning, Assessment, Sync & Result Review | Verified via `engine.test.js`, `AppFlow.test.jsx`, `StudentDashboardFlow.test.jsx` |
| `DB-01..02` | Normalized 6-table Supabase Schema, Seed Data, RLS Policies & Triggers | Applied to `lsxhooeuqvumyjahclpu` & verified via `execute_sql` / `get_advisors` |
| `AUTH-01` | Student Registration, Login, Separate Teacher Login & Profile Management | Verified via `authService.test.js` & `AuthFlow.test.jsx` |
| `DASH-01` | Responsive Student Dashboard (`7G502` & `7G602`, History & Feedback) | Verified via `StudentDashboardFlow.test.jsx` & `AppFlow.test.jsx` |
| `P8-01` | Practical 8 (`7G602`) 4-Email Workspace, Validation, Drafts & Submission | Verified via `emailAndNoPaste.test.js` & `Practical8AndTeacherFlow.test.jsx` |
| `SEC-01` | Client-Side Copy-Paste Deterrent on Designated Student Writing Fields | Verified via `emailAndNoPaste.test.js` & `Practical8AndTeacherFlow.test.jsx` |
| `TDASH-01` | Teacher Dashboard, Student Search, Configurable Rubric & 4-Email Grading | Verified via `Practical8AndTeacherFlow.test.jsx` & `AuthFlow.test.jsx` |

---

## 3. Pending Items

- **Playwright Browser E2E Suite:** Optional real-browser Chromium viewport testing (`320px`–`1280px`) if `@playwright/test` is added later.

*(Note: Original unmodified college logo `public/college-logo.png` and official Government Polytechnic, Chhatrapati Sambhajinagar UI redesign are now completed and verified.)*

---

## 4. Future Syllabus Practicals & Deferred Roadmap (Out of Scope Now)

- Additional syllabus practicals beyond Practical 3 (`7G502`) and Practical 8 (`7G602`).
- AI features (chatbots, automated essay grading, speech recognition).
- Audio/video language lab features, payment/subscription systems, or bulk attendance/PDF export.
