# Frontend Design — Virtual Language Lab (V2)

> **Status:** Baseline — To Be Refined in Phase 4

## Preserved Brand Assets
- Official logo: `public/college-logo.png` *(do not redraw, crop, recolor, or distort; preserve aspect ratio with `object-fit: contain`)*
- Favicon: `public/favicon.svg`
- Existing color/typography tokens preserved for reference in `src/styles/tokens.css`

## Confirmed UI Requirements
- Clean, reusable component architecture.
- Responsive layouts for desktop, tablet, and mobile.
- Separate dashboards and navigation flows for Admin, Teacher, and Student.
- **Generic, data-driven Practical Engine UI:**
  - Single route pattern (e.g., `/student/practicals/:assignmentId`) — never practical-specific routes or components.
  - Activity Renderer Registry maps each `activity_type` to an isolated component (e.g., MCQ, fill-in-the-blank, word builder, sentence completion, written response, email draft).
  - Adding a new practical with existing activity types requires **zero UI changes**; adding a new activity type adds one isolated renderer file and registers it.
  - Shared Admin Practical Builder renders forms driven by each activity type's schema and shows validation errors before publishing.
  - Teacher Review screen renders any practical's submitted responses and optional rubric dynamically from the snapshotted `practical_version`.
- Clear, understandable authentication and validation error messages.

## Open Design Decisions
- Exact navigation layout (sidebar vs. top nav) per role dashboard.
- Component styling approach (CSS Modules with `tokens.css` vs. alternatives).
- Notification UI placement and unread indicator behavior.
