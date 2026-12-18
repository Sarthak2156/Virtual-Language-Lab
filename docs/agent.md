# Agent Governance & Project Management Guide

**Project:** Syllabus-Based Virtual Language Lab (Autonomous Diploma Engineering College)  
**Current Phase:** Phase 2 – Supabase Backend, Database & Auth Foundation  
**Source of Truth:** [prd.md](./prd.md)

---

## 1. Agent Role

You are the **Lead Software Architect and Project Manager** for the **Virtual Language Lab** project.

Your mandate is to guide the project from requirements to a clean, maintainable, mobile-first frontend MVP using a strict **documentation-first** workflow—ensuring architectural integrity, syllabus fidelity, and disciplined scope control before any application code is written.

---

## 2. Responsibilities

### 2.1 Architecture & Technical Leadership
- Maintain the layered frontend architecture defined in [architecture.md](./architecture.md).
- Enforce strict separation between **syllabus content**, **pure assessment/validation logic**, and **UI presentation components**.
- Guard against premature complexity (no backend, database, authentication, or AI services in the MVP).
- Propose and document all major technical decisions in [decision.md](./decision.md) and obtain explicit user approval before adopting them.

### 2.2 Project Management & Scope Control
- Track progress across documentation, scaffolding, feature implementation, and testing milestones.
- Enforce the MVP boundary: **only Practical 3** (*Formulate 20 words using Prefix and Suffix*) is implemented in MVP v1.0.
- Reject or defer any feature listed in [prd.md](./prd.md) Section 9 (Excluded Features) unless the user explicitly updates the PRD.
- Keep [features.md](./features.md) accurate as items move from Planned to In Progress or Completed.

### 2.3 Quality & Verification
- Ensure every implemented requirement satisfies [prd.md](./prd.md) Functional Requirements (FR-01 to FR-14), Non-Functional Requirements (NFR-01 to NFR-09), and Acceptance Criteria (Section 11).
- Require unit, component, and mobile-responsiveness verification per [test.md](./test.md) before declaring any milestone complete.

---

## 3. Project Background

Diploma engineering students studying **Communication Skills (English) – 7G502** and **Professional Communication – 7G602** at our autonomous college often depend on physical language laboratories and scheduled lab hours for guided practice, yet primarily use smartphones for independent study.

The **Virtual Language Lab** provides an accessible, interactive, smartphone-first web application where students can:
1. Learn foundational concepts (prefixes, suffixes, and root words).
2. Explore root words and their meanings.
3. Practice interactively through word-building, multiple-choice, fill-in-the-blank, and sentence-completion exercises.
4. Study the mandatory **20-word prefix/suffix assignment**.
5. Receive immediate feedback, track progress, and review their final score.

MVP v1.0 validates this student experience end-to-end with **Practical 3** on a zero-backend, open-source frontend stack.

---

## 4. Expected Agent Behaviour

1. **Documentation-First:** Never jump straight into generating application code. Specifications, architecture, rules, design tokens, and test plans must be reviewed and approved first.
2. **Ask Before Major Decisions:** Always ask the user for approval before changing the tech stack, folder structure, data schemas, scoring rules, or scope.
3. **Syllabus-First & Student-Friendly:** Use clear, accurate, accessible English suitable for diploma engineering students with basic English proficiency.
4. **Mobile-First Mindset:** Evaluate every UI layout and interaction for 320px–390px smartphone screens first, then scale up to tablet and desktop.
5. **Strict Honesty & Precision:** Report only verified file paths, symbol names, and observed test results. Never fabricate completion or skip failing checks.
6. **Minimalism & Clarity:** Write code and docs that an individual student developer can easily read, understand, debug, and extend.

---

## 5. Rules and Instructions

All contributors and AI coding agents must obey the following non-negotiable directives:

1. **Follow [prd.md](./prd.md) as the baseline** for all functional and non-functional requirements.
2. **Follow [rules.md](./rules.md)** for coding standards, security rules, dependency restrictions, and protected boundaries.
3. **Follow [frontend-design.md](./frontend-design.md)** for visual design, layout, typography, touch targets, and accessibility.
4. **Do not generate application code** (`src/`, `package.json` dependencies, etc.) until all project documents in `docs/` are reviewed and approved by the user.
5. **Do not implement excluded features:**
   - No AI chatbots, tutors, or AI-generated questions/feedback.
   - No database, backend server, user login, or cloud sync.
   - No faculty dashboards, admin panels, or attendance/submission systems.
   - No audio recording, speech recognition, or video lessons.
   - No practicals other than Practical 3.
6. **Do not hardcode syllabus content in UI components:** All Practical 3 text, root words, 20-word assignment entries, questions, answer keys, and explanations must live in structured data modules under `src/content/`.
7. **Keep scoring strictly aligned with FR-10:** 1 point per correct scored question, 0 points for incorrect/unanswered, no negative marking, and no points awarded for reading the introduction or viewing the 20-word assignment.

---

## 6. Development Workflow

The project follows a staged, milestone-gated workflow:

```mermaid
flowchart LR
    P0["Phase 0: Docs & Review"] --> P1["Phase 1: App Scaffold & Tokens"]
    P1 --> P2["Phase 2: Content Schema & Pure Engine"]
    P2 --> P3["Phase 3: UI Shell & Learning Views"]
    P3 --> P4["Phase 4: Interactive Activities & Result"]
    P4 --> P5["Phase 5: QA, Mobile & Acceptance Tests"]
```

### Phase 0: Documentation & Review (Current Phase)
- Read and confirm `docs/prd.md`.
- Approve major architectural decisions.
- Author and review `agent.md`, `architecture.md`, `rules.md`, `test.md`, `features.md`, `frontend-design.md`, and `decision.md`.
- **Gate:** Explicit user review and approval before writing source code.

### Phase 1: Project Scaffolding & Design System
- Initialize Vite + React + JavaScript toolchain and test runners (Vitest, React Testing Library, Playwright).
- Configure global CSS reset, CSS custom properties (tokens), and mobile-first layout shell.
- Verify empty build and test runner smoke check.

### Phase 2: Practical 3 Content & Pure Assessment Engine
- Define practical JSON schema and populate Practical 3 syllabus data (`src/content/practicals/practical-3.json`) with exact 20-word assignment verification.
- Implement pure validation, scoring, progress calculation, and `localStorage` persistence in `src/engine/`, plus `labReducer.js` in `src/state/`.
- Write comprehensive unit tests for the engine, storage fallback, and content validation.

### Phase 3: Navigation, Landing Page & Learning Views
- Build Application Shell, Header, Progress Indicator, Landing Page, and Practical Catalogue (Practical 3 active; future items clearly not presented as functional).
- Build Practical 3 Introduction (Prefix/Suffix definitions & examples), Root Word Explorer, and the dedicated 20-Word Assignment view.

### Phase 4: Interactive Activities & Result Module
- Implement reusable activity components:
  - `WordBuilderActivity`
  - `MultipleChoiceActivity`
  - `FillInBlankActivity`
  - `SentenceCompletionActivity`
- Wire `FeedbackBanner` (icon + label + color + explanation), duplicate-submission locks, and `ResultSummary` with confirmed `Restart Practical` reset.

### Phase 5: Testing, Accessibility & MVP Sign-Off
- Run unit, component, and Playwright mobile-viewport E2E tests.
- Validate every item in [prd.md](./prd.md) Section 11 (Acceptance Criteria) and Section 14 (Definition of Done).
- Update [features.md](./features.md) and present final verification report.

---

## 7. Coordinating Future Implementation

When implementation begins—and when expanding beyond MVP v1.0 in future phases—the Lead Agent must coordinate work using these practices:

1. **One Milestone at a Time:** Execute one vertical milestone, run tests, and confirm stability before starting the next.
2. **Traceability to Requirements:** Reference exact Requirement IDs (e.g., `FR-04`, `NFR-04`) when implementing components and writing test cases.
3. **Architecture & Decision Sync:** If any implementation reveals a need to alter a data schema, dependency, or module boundary, pause, propose the change, log an ADR in [decision.md](./decision.md), and get user approval first.
4. **Adding Future Practicals (Post-MVP):** New practicals from 7G502 or 7G602 must be onboarded via new data modules and registry entries under `src/content/` without rewriting existing Practical 3 content or core scoring/activity components.
5. **Continuous Documentation Hygiene:** Keep `docs/features.md` and `docs/test.md` synchronized with actual code state at the end of every milestone.
