# Frontend Design Specification

**Project:** Syllabus-Based Virtual Language Lab  
**MVP Scope:** Practical 3 – Prefix and Suffix Vocabulary Builder  
**Source of Truth:** [prd.md](./prd.md) (NFR-01, NFR-02, NFR-04) & [architecture.md](./architecture.md)

---

## 1. UI Design Philosophy

The Virtual Language Lab is designed as a **calm, focused academic practice studio** tailored for diploma engineering students studying primarily on smartphones.

- **Clarity Over Decoration:** Every screen has one clear purpose (learn, practice, review, or see results) with minimal visual noise.
- **Tactile & Encouraging:** Interactive word-building tiles, option cards, and progress indicators feel crisp and responsive without distracting animations or game-like clutter.
- **Low Reading Fatigue:** Short paragraphs, structured word cards, highlighted affixes (`un-`, `-ness`), and generous breathing room make English concepts easy to scan on small screens.
- **Mobile-First Ergonomics:** Primary actions (`Start Practical`, `Submit Answer`, `Continue`, `Restart Practical`) sit naturally within thumb reach and span full width on mobile.

---

## 2. Color Palette (`src/styles/tokens.css`)

All color pairs are selected to meet or exceed **WCAG 2.1 AA contrast (>= 4.5:1 for normal text, >= 3:1 for large text and UI borders)**.

| Token | Hex Value | Usage |
| :--- | :--- | :--- |
| `--color-navy` | `#304785` | Primary institutional navy (header accent, active tabs, headings, sign-out) |
| `--color-navy-dark` | `#22356B` | Navy hover state |
| `--color-bg-page` | `#F5F7FC` | Page canvas (soft cool blue-grey) |
| `--color-bg-surface` | `#FFFFFF` | Cards, forms, modals, content surfaces |
| `--color-bg-subtle` | `#EEF3FB` | Secondary callouts, table headers, subtle containers |
| `--color-text-primary` | `#17243B` | Headings, questions, primary body text |
| `--color-text-secondary` | `#637083` | Helper descriptions, metadata labels |
| `--color-primary` | `#2455D6` | Royal blue primary buttons, active progress bar, links |
| `--color-primary-hover` | `#1D45B5` | Royal blue button hover/active state |
| `--color-primary-soft` | `#EAF1FF` | Highlighted affix pills, active option background, portal banner |
| `--color-border` | `#D8DFEA` | Default card and input borders |
| `--color-border-strong` | `#94A3B8` | Focused or high-contrast interactive borders |
| `--color-info-text` | `#304785` | Concept callouts and status badges |
| `--color-focus-ring` | `#2455D6` | 3px high-visibility keyboard focus outline |
| `--color-success-bg` | `#F0FDF4` | Correct feedback banner & option highlight |
| `--color-success-border` | `#16A34A` | Correct feedback outline |
| `--color-error-text` | `#991B1B` | Incorrect feedback heading & icon |
| `--color-error-bg` | `#FEF2F2` | Incorrect feedback banner & option highlight |
| `--color-error-border` | `#DC2626` | Incorrect feedback outline |
| `--color-info-text` | `#1E3A8A` | Prefix/Suffix concept callout accent |
| `--color-focus-ring` | `#2563EB` | 3px high-visibility keyboard focus outline |

> **Non-Color Rule:** Semantic states (`Correct`, `Incorrect`, `Active`, `Prefix`, `Suffix`) **always** combine color with explicit text labels and icons (`✓`, `✕`).

---

## 3. Typography

Zero external web-font network requests ensure instant first paint on slow mobile data (NFR-03):

- **Sans-Serif Stack (`--font-sans`):** `system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`
- **Monospace/Affix Stack (`--font-mono`):** `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` (used subtly for affix badges such as `un-`, `im-`, `-ful`, `-ment`)

### Responsive Type Scale
| Element | Mobile Size | Tablet/Desktop Size | Weight & Line Height |
| :--- | :--- | :--- | :--- |
| App / Page Title (`h1`) | `1.5rem` (24px) | `1.875rem` (30px) | `700`, `1.25` |
| Section Heading (`h2`) | `1.25rem` (20px) | `1.375rem` (22px) | `600`, `1.3` |
| Question Prompt | `1.125rem` (18px) | `1.25rem` (20px) | `600`, `1.4` |
| Body / Explanations | `1rem` (16px) | `1rem` (16px) | `400`, `1.6` |
| Helper / Progress Caption | `0.875rem` (14px) | `0.875rem` (14px) | `500`, `1.4` |

Minimum readable body size is **16px** (`1rem`) on mobile to prevent browser auto-zoom on form inputs and ensure effortless reading.

---

## 4. Layout Architecture

- **Header & Original College Logo:** Sticky white/light-blue header with a 4px navy-blue top accent bar, original unmodified `/college-logo.png` (`object-fit: contain`), **Government Polytechnic, Chhatrapati Sambhajinagar** title, and **Virtual Language Lab** subtitle.
- **Centered Reading & Dashboard Container:** `max-width: 860px; margin-inline: auto;` with `16px` horizontal padding on mobile (`24px` on tablet/desktop).
- **Footer Navigation Bar inside Practical:**
  - Clear `Back` (when applicable for learning sections) and primary `Continue` / `Submit Answer` / `Next Question` buttons.

---

## 5. Mobile-First Design Rules

1. **Base Styles Target `320px–480px` First:** All cards, option lists, and action buttons default to `width: 100%` vertical stacks.
2. **Minimum Touch Targets:** Every clickable button, radio option card, affix chip, and filter tab has `min-height: 44px` (48px recommended for primary CTAs and MCQ options) and `gap: 12px` between adjacent targets to prevent mis-taps.
3. **Zero Horizontal Overflow:**
   - Use `box-sizing: border-box` globally.
   - Wrap long example sentences naturally (`overflow-wrap: break-word`).
   - **20-Word Assignment Responsive Pattern:**
     - `< 768px` (Mobile): Render each of the 20 words as a clean **stacked vocabulary card** (`Root Word -> Prefix/Suffix -> Formed Word` + meanings).
     - `>= 768px` (Tablet/Desktop): Render a clean, scannable **responsive table** with sticky column headers.
4. **Input Ergonomics (Fill-in-the-Blank):** `font-size: 16px`, clear border, `autocapitalize="none"`, `autocomplete="off"`, and `spellcheck={false}` so mobile keyboards do not silently autocorrect away the student's intended prefix/suffix spelling test.

---

## 6. Component Styles

### 6.1 Landing Hero & Practical Card
- Compact hero introducing **Virtual Language Lab** for an **Autonomous Diploma Engineering Institute** with **Communication Skills (7G502) / Professional Communication (7G602)** syllabus context, plus an unmodified slot for the original supplied college logo.
- Featured **Practical 3 Card** with active badge (`Available`), title (`Practical 3: Formulate 20 Words Using Prefix and Suffix`), brief summary of activities, and a prominent full-width-on-mobile `Start Practical` button.

### 6.2 Concept Cards (Prefix & Suffix Introduction)
- Side-by-side on desktop (`>= 768px`), stacked on mobile.
- Visual formula pills: e.g., `[un-] + [happy] = unhappy`, `[care] + [-ful] = careful`.

### 6.3 Root Word Explorer Cards
- Clean card showing:
  - **Root Word** + meaning
  - **Affix Badge** (`Prefix: dis-` or `Suffix: -ness`)
  - **Formed Word** + resulting meaning + optional example sentence.
- Simple filter pills: `All` | `Prefixes` | `Suffixes`.

### 6.4 Word-Builder Activity
- Displays Root Word + Meaning at top.
- Shows a live **Word Preview Box**: e.g., `[ ___ ] + happy` or `care + [ ___ ]`, updating live as the student selects an affix chip (`un-`, `dis-`, `im-`, `re-`).
- Clear `Submit Word` button (disabled until an affix chip is selected).

### 6.5 Multiple-Choice & Sentence-Completion Option Cards
- Full-width tactile cards with visible selection ring, letter/radio indicator (`A`, `B`, `C`, `D`), and distinct states:
  - **Default:** White surface, subtle border.
  - **Selected (before submit):** Primary soft fill + 2px primary border.
  - **Correct (after submit):** Green border, green soft fill, `✓` badge.
  - **Incorrect (selected wrong after submit):** Red border, red soft fill, `✕` badge.
  - **Disabled (locked after submit):** Prevents duplicate clicks while keeping readable contrast.

### 6.6 Instant Feedback Banner
- Appears directly below the activity upon submission:
  - **Correct:** `✓ Correct!` + optional short explanation.
  - **Incorrect:** `✕ Not quite.` + `Correct answer: <word>` + optional short explanation.
- Followed immediately by `Next Question` (or `Proceed to 20-Word Assignment` on the final scored item).

### 6.7 Result Summary View
- Centered score card displaying:
  - Practical Title & `Completed` status badge.
  - Large Score fraction (e.g., `14 / 16`) and Percentage (`88%`).
  - Performance Tier pill (`Excellent`, `Very Good`, `Good`, `Needs More Practice`).
  - Breakdown tiles: `Total Questions`, `Correct`, `Incorrect`.
  - Disclaimer note clarifying this is self-assessment practice (not official faculty grading).
  - `Restart Practical` button opening `ConfirmDialog` before resetting.

---

## 7. Accessibility Checklist (PRD NFR-04)

- **Semantic Landmarks:** `<header>`, `<main>`, `<nav>`, `<section>`, `<dialog>` (or `role="dialog"` with `aria-modal="true"`).
- **Keyboard Navigation:** All chips, options, inputs, and buttons are reachable via `Tab` / `Shift+Tab` and activatable via `Enter` / `Space`.
- **Visible Focus:** `:focus-visible` renders a `3px solid var(--color-focus-ring)` with `2px` offset—never `outline: none` without replacement.
- **Screen Reader Support:**
  - Radio groups use `role="radiogroup"` / native `<fieldset>` + `<legend>` or `aria-checked`.
  - Text input in Fill-in-the-Blank uses an explicit `<label>` linked via `htmlFor`.
  - `FeedbackBanner` uses `aria-live="polite"` so instant feedback is announced immediately.
  - Progress bar uses `role="progressbar"` with `aria-valuenow`, `aria-valuemin="0"`, and `aria-valuemax`.
- **Reduced Motion:** Respect `@media (prefers-reduced-motion: reduce)` by disabling CSS transitions.
