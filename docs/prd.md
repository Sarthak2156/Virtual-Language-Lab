# Product Requirements Document (PRD)
# Syllabus-Based Virtual Language Lab

**Project Type:** Mobile-First Educational Web Application  
**Target Audience:** Diploma Engineering Students & Faculty (Autonomous College)  
**Initial Curriculum Reference:** Communication Skills (English) – 7G502 and Professional Communication – 7G602 *(course codes used as academic syllabus references only; no external board affiliation claimed)*  
**Development Approach:** Documentation-First, Modular, Incremental Full-Stack Development  
**Release:** Phase 2 – Supabase Backend & Auth Foundation (extending Practical 3 MVP)  
**Status:** Active Development

---

# 1. Project Overview

## 1.1 Project Description

The Syllabus-Based Virtual Language Lab is a responsive web application designed to help diploma engineering students improve their English language skills and professional communication abilities through interactive, syllabus-aligned practical activities.

The application will provide a digital alternative to traditional language laboratory activities, allowing students to practice English using smartphones, tablets, laptops, or desktop computers.

The platform will initially focus on a single practical from the Communication Skills (English) subject:

**Practical 3: Formulate 20 words using Prefix and Suffix.**

Students will learn the basic concepts of prefixes and suffixes, explore root words and their meanings, participate in interactive word-building exercises, complete practice questions, receive instant feedback, and view their final performance.

The application will be designed using a modular structure so that additional syllabus practicals can be introduced in future versions without redesigning the entire application.

## 1.2 Product Vision

To create an accessible, interactive, and syllabus-oriented virtual language laboratory that enables diploma engineering students to practice English independently and supports faculty in delivering practical-based language education.

## 1.3 Product Principles

The development must follow these principles:

1. **Syllabus First:** All learning content must align with the prescribed curriculum.
2. **Mobile First:** The application must be comfortable to use on smartphones.
3. **Documentation First:** Requirements and project structure must be defined before implementation.
4. **Modular Development:** Learning content, application logic, and UI components must remain separate.
5. **Simplicity:** Implement only the functionality required for the current MVP.
6. **No Premature AI:** The current release must not depend on AI services.
7. **Database & Role Security:** Student accounts, practical attempts, submissions, and teacher evaluations are persisted in Supabase PostgreSQL with Row Level Security (RLS), while `localStorage` serves only as an offline/draft fallback.
8. **Autonomous College Identity:** Do not claim affiliation, approval, or certification by MSBTE or any external board; use the original supplied college logo unchanged.
9. **Extensibility:** Future practicals should be addable through structured content and reusable components.

---

# 2. Problem Statement

Traditional language laboratory activities often depend on institutional laboratory infrastructure, scheduled practical sessions, and individual access to computers.

However, students frequently use smartphones as their primary digital learning devices.

Language learning requires repeated practice, interaction, correction, assessment, and feedback. Students may not get sufficient opportunities to practice independently outside laboratory sessions.

Faculty members also need convenient ways to organize practical activities, monitor student performance, assess submissions, and maintain academic records.

The proposed Virtual Language Lab addresses these challenges by providing:

- Smartphone-accessible language practice.
- Interactive learning activities.
- Immediate correctness feedback.
- Structured syllabus-based practicals.
- Self-assessment and score calculation.
- A foundation for future faculty-oriented assessment and record management.

The initial MVP will validate the student learning experience through one practical before expanding into additional activities and institutional features.

---

# 3. Objectives

## 3.1 Primary Objectives

1. Develop a mobile-friendly web application for diploma engineering students.
2. Implement Communication Skills Practical 3 on prefixes and suffixes.
3. Provide an introductory explanation of prefixes, suffixes, and root words.
4. Enable students to construct words interactively.
5. Provide multiple-choice, fill-in-the-blank, and sentence-completion exercises.
6. Give immediate feedback on submitted answers.
7. Calculate student scores automatically.
8. Display progress throughout the practical.
9. Provide a final result summary after completion.
10. Maintain separation between syllabus content and UI components.
11. Create a reusable foundation for future syllabus practicals.

## 3.2 Secondary Objectives

- Reduce dependency on traditional laboratory computers.
- Encourage independent language practice.
- Make English learning more engaging through interactive activities.
- Support future integration of faculty assignments and student performance records.

---

# 4. Target Users

## 4.1 Primary User: Diploma Engineering Student

**Profile:**

- Student enrolled in a diploma engineering program.
- Studying Communication Skills (English) or Professional Communication.
- May have limited access to traditional language laboratory facilities.
- Primarily accesses learning applications through smartphones.

**Needs:**

- Simple explanations of English concepts.
- Interactive practice rather than passive reading.
- Immediate feedback on mistakes.
- Progress tracking.
- Clear practical completion status.
- Convenient access without unnecessary registration.

## 4.2 Secondary User: Faculty Member

Faculty members are important stakeholders, but faculty-specific functionality will not be implemented in the MVP.

Future needs may include:

- Assigning practicals.
- Tracking student completion.
- Viewing student scores.
- Reviewing submissions.
- Maintaining practical assessment records.

## 4.3 Future User: Application Administrator

Future administrative functionality may include:

- Managing syllabus content.
- Publishing practicals.
- Managing academic batches.
- Managing student and faculty accounts.

---

# 5. User Stories

## 5.1 Student User Stories

**US-01: Access the Practical**

As a student, I want to open the language lab and select the available practical so that I can begin learning.

**US-02: Understand the Concept**

As a student, I want a simple explanation of prefixes and suffixes so that I understand how words are formed.

**US-03: Learn Root Words**

As a student, I want to see root words with their meanings so that I can understand the foundation of word formation.

**US-04: Build Words Interactively**

As a student, I want to combine prefixes or suffixes with root words so that I can practice word formation.

**US-05: Practice Through Questions**

As a student, I want to solve multiple-choice and fill-in-the-blank questions so that I can test my understanding.

**US-06: Complete Sentences**

As a student, I want to select appropriate words to complete sentences so that I can understand how formed words are used in context.

**US-07: Receive Feedback**

As a student, I want to receive immediate feedback after answering a question so that I can identify and correct my mistakes.

**US-08: Track Progress**

As a student, I want to see how many questions I have completed so that I know how much of the practical remains.

**US-09: View Final Results**

As a student, I want to see my final score, correct answers, and completion status so that I can evaluate my performance.

**US-10: Use the Application on Mobile**

As a student, I want the application to work comfortably on my smartphone so that I can practice without needing a computer laboratory.

## 5.2 Faculty-Oriented Future User Stories

These user stories are recorded for future planning only.

- As a faculty member, I want to assign practicals to students.
- As a faculty member, I want to monitor student completion.
- As a faculty member, I want to review student scores.
- As a faculty member, I want to maintain practical assessment records.
- As a faculty member, I want to manage syllabus-based practical content.

---

# 6. Functional Requirements

## FR-01: Application Landing Page

The application must provide a simple landing page introducing the Virtual Language Lab.

It must display:

- Application name.
- Short description.
- Subject or curriculum context.
- Available practical.
- Practical title.
- Start Practical button.

Only Practical 3 will be available in the initial MVP.

The interface must not display incomplete practicals as functional or allow navigation to nonexistent activities.

## FR-02: Practical Introduction

The application must provide a learning introduction covering:

### Prefix

A prefix is a group of letters added before a root word to change its meaning.

Examples:

- Happy → Unhappy
- Possible → Impossible
- Agree → Disagree

### Suffix

A suffix is a group of letters added after a root word to change its meaning or grammatical form.

Examples:

- Teach → Teacher
- Care → Careful
- Kind → Kindness

The introduction must contain:

- Definition.
- Simple explanation.
- Examples.
- Root word identification.
- Short learning instructions.

The introduction must be understandable to diploma students with basic English proficiency.

## FR-03: Root Word and Meaning Display

The application must display root words and their meanings as structured learning content.

Each root word entry should contain:

- Root word.
- Meaning.
- Prefix or suffix used.
- Resulting word.
- Meaning of the resulting word.
- Example sentence, where applicable.

The learning content must be stored separately from UI components.

The UI must render the content dynamically from the configured practical data.

## FR-04: Interactive Word-Building Activity

The application must provide an interactive word-building activity.

Students must be able to:

1. View a root word.
2. View its meaning.
3. Select an appropriate prefix or suffix.
4. Construct a resulting word.
5. Submit their answer.
6. Receive correctness feedback.
7. Continue to the next activity.

The application must validate the constructed word against the configured correct answer.

Word-building activities must use predefined syllabus-related content.

Free-form AI-based word generation is not required.

## FR-05: Multiple-Choice Questions

The application must provide multiple-choice questions.

Each question must contain:

- Question text.
- Four answer options.
- One correct answer.
- Optional explanation.

Students must:

1. Select an answer.
2. Submit or confirm the answer.
3. Receive feedback.
4. Continue to the next question.

The application must prevent an unanswered question from being marked correct.

The correctness feedback must clearly distinguish correct and incorrect answers.

## FR-06: Fill-in-the-Blank Questions

The application must provide fill-in-the-blank questions.

Each question must contain:

- Sentence or question text.
- A blank or answer input.
- Expected correct answer.
- Optional explanation.

The student must enter or select the missing word and submit the answer.

The application must compare the submitted answer with the configured correct answer.

For text-based answers, comparison should ignore leading and trailing spaces and letter case.

The initial MVP does not require advanced spelling correction or semantic answer evaluation.

## FR-07: Sentence Completion Activity

The application must provide sentence-completion activities using words formed with prefixes and suffixes.

Students must be able to:

- Read a sentence containing a missing word.
- Select an appropriate word from available options.
- Submit their answer.
- Receive immediate feedback.

The correct answer must fit the intended grammatical and contextual meaning.

## FR-08: Practical Assignment of 20 Words

The practical must contain a structured assignment covering 20 words formed using prefixes and suffixes.

The assignment must include:

- Root word.
- Root word meaning.
- Prefix or suffix.
- Formed word.
- Meaning of the formed word.

The assignment must be available as a dedicated learning or revision section.

The content must be configurable without changing the UI component code.

The assignment must be linked to Practical 3.

The application must distinguish the assignment content from the interactive assessment questions.

The 20-word assignment is mandatory practical content and must not be omitted even if interactive exercises use a subset of the words.

## FR-09: Instant Feedback

The application must provide immediate feedback after answer submission.

Feedback must indicate:

- Whether the answer is correct.
- The correct answer, when the student is incorrect.
- A short explanation, when configured.

Feedback must be visible and understandable on mobile screens.

The application must not rely exclusively on color to communicate correctness.

## FR-10: Score Calculation

The application must calculate the student's score automatically.

The initial scoring model must be:

- One point for each correctly answered scored question.
- Zero points for each incorrectly answered scored question.
- No negative marking.

The score must be calculated from assessment questions, not from reading the introduction or viewing the 20-word assignment.

The application must display:

- Total questions attempted in the assessment.
- Correct answers.
- Incorrect answers.
- Final score.
- Percentage score.
- Completion status.

The score calculation must use the configured assessment question count.

## FR-11: Progress Display

The application must provide a progress indicator.

The progress indicator must display:

- Current activity or question number.
- Total activities or questions in the current section.
- Progress percentage or visual progress bar.

Progress must update when a student completes an activity.

The progress display must not count introductory reading as a scored question.

## FR-12: Final Result Page

After the student completes the practical assessment, the application must display a final result page.

The result page must contain:

- Practical title.
- Completion message.
- Total scored questions.
- Correct answers.
- Incorrect answers.
- Score percentage.
- Final score.
- Performance summary.
- Restart Practical button.

A performance summary may use simple score-based labels.

Suggested labels:

- 90–100%: Excellent
- 75–89%: Very Good
- 60–74%: Good
- Below 60%: Needs More Practice

The result page must not claim official academic certification or faculty evaluation.

## FR-13: Restart Practical

Students must be able to restart the practical.

Restarting must:

- Reset question progress.
- Reset selected answers.
- Reset assessment score.
- Reset completion status.
- Return the student to the beginning of the practical.

The application must ask for confirmation before discarding the current attempt.

## FR-14: Frontend-Only Operation

The initial MVP must work without:

- Database.
- Authentication.
- Backend server.
- External AI services.
- External API dependencies.

Assessment logic and content must run within the frontend application.

---

# 7. Non-Functional Requirements

## NFR-01: Mobile Responsiveness

The application must be mobile-first.

It must support:

- Smartphones.
- Tablets.
- Laptops.
- Desktop browsers.

The interface must adapt to different screen sizes without horizontal scrolling under normal usage.

## NFR-02: Usability

The application must be easy to understand for students with basic computer literacy.

Navigation must be simple and consistent.

Students must be able to identify:

- Where to start.
- What activity they are performing.
- How to submit an answer.
- How to continue.
- How to view their result.

## NFR-03: Performance

The initial application should load quickly on ordinary mobile internet connections.

The application must avoid unnecessary dependencies, large assets, and excessive rendering complexity.

## NFR-04: Accessibility

The interface should follow basic accessibility practices.

Requirements:

- Readable text.
- Sufficient color contrast.
- Visible focus states.
- Keyboard-accessible controls.
- Proper labels for input elements.
- Touch-friendly buttons.
- Feedback that does not rely only on color.

## NFR-05: Maintainability

The codebase must be modular.

Learning content must be stored independently from UI components.

Assessment logic must be reusable and separated from presentation.

Adding a new practical must not require rewriting the existing word-building or assessment components.

## NFR-06: Reliability

The application must:

- Validate answers consistently.
- Avoid duplicate scoring for the same question.
- Prevent progress from exceeding the configured total.
- Handle unanswered questions correctly.
- Avoid displaying incorrect final results.

## NFR-07: Security

The frontend MVP must not collect sensitive student information.

No API keys, credentials, or secrets must be embedded in the frontend.

The application must not request unnecessary permissions.

## NFR-08: Compatibility

The application should support modern versions of commonly used browsers, including:

- Google Chrome.
- Microsoft Edge.
- Mozilla Firefox.
- Safari.

## NFR-09: Cost

The MVP should use free and open-source technologies wherever practical.

It must not require paid APIs, AI subscriptions, database hosting, or authentication services to function.

---

# 8. Initial MVP Scope

## 8.1 MVP Definition

The MVP is a working frontend prototype that implements one syllabus-based practical end-to-end.

**Practical 3: Formulate 20 Words Using Prefix and Suffix**

The application must support the following learning sequence:

1. Open the Virtual Language Lab.
2. Select Practical 3.
3. Read the introduction.
4. Explore root words and their meanings.
5. Complete interactive word-building exercises.
6. Solve multiple-choice questions.
7. Complete fill-in-the-blank questions.
8. Complete sentence-completion activities.
9. View progress during the practical.
10. Receive immediate feedback.
11. Complete the 20-word assignment.
12. Finish the assessment.
13. View the final result.
14. Restart the practical if desired.

## 8.2 MVP Functional Modules

The initial application should be divided into the following modules.

### Module 1: Application Shell

Responsible for:

- Main layout.
- Header.
- Navigation.
- Responsive structure.
- Landing page.

### Module 2: Practical Catalogue

Responsible for:

- Displaying available practicals.
- Practical descriptions.
- Practical selection.
- Practical availability status.

Initially, only Practical 3 is active.

### Module 3: Learning Content

Responsible for:

- Introduction.
- Definitions.
- Examples.
- Root words.
- Word meanings.
- 20-word assignment.

### Module 4: Word-Building Activity

Responsible for:

- Root word display.
- Prefix and suffix selection.
- Word construction.
- Answer validation.
- Feedback.

### Module 5: Assessment Engine

Responsible for:

- Question presentation.
- Answer selection.
- Answer submission.
- Correctness validation.
- Scoring.
- Assessment progress.

### Module 6: Result Module

Responsible for:

- Score summary.
- Correct and incorrect answer counts.
- Percentage calculation.
- Completion status.
- Restart functionality.

## 8.3 MVP State Management

The MVP must use frontend state to maintain:

- Current practical.
- Current activity.
- Current question index.
- Selected answers.
- Completed questions.
- Assessment score.
- Feedback state.
- Completion status.

The application does not require server-side persistence.

Refreshing the browser may reset the current attempt in the MVP.

Persistent storage may be introduced later if student progress retention becomes a requirement.

## 8.4 MVP Content Management

All syllabus content must be maintained in structured data files or equivalent content modules.

The content structure should support:

- Practical identification.
- Practical title.
- Subject information.
- Introduction.
- Root word list.
- Prefix and suffix definitions.
- Assignment data.
- Activity data.
- Question data.
- Answer keys.
- Explanations.
- Scoring configuration.

The UI must not hardcode syllabus content directly inside reusable presentation components.

---

# 9. Features Explicitly Excluded from MVP

The following features must not be implemented in the initial version.

## 9.1 AI Features

- AI chatbot.
- AI English tutor.
- AI-generated questions.
- AI-generated word formation.
- AI grammar correction.
- AI pronunciation evaluation.
- AI speech recognition.
- AI conversation simulation.
- AI-based performance recommendations.

## 9.2 Deferred Platform Features (Not in Current Phase)
- Automated bulk report exports (PDF/CSV) and institutional attendance tracking.
- Multi-institution tenant management.

*(Note: Student registration/login, Teacher authentication, Supabase database persistence, Student/Teacher dashboards, Practical 8 Email Drafting, and client-side copy-paste deterrents are now promoted into active project scope in Section 16 below.)*

## 9.4 Advanced Language Lab Features

- Speech recording.
- Audio pronunciation analysis.
- Listening comprehension.
- Voice-based conversation.
- Live speaking assessment.
- Video-based learning.
- Peer-to-peer interaction.

## 9.5 Other Syllabus Practicals

The application must not implement all practicals from Communication Skills 7G502 or Professional Communication 7G602 in the initial MVP.

Only Practical 3 will be implemented.

Future practicals must be introduced as separate content and feature modules.

## 9.6 Other Excluded Features

- Payment systems.
- Subscription systems.
- Gamification with complex rewards.
- Leaderboards.
- Social networking.
- Offline synchronization.
- Advanced analytics.
- Multi-institution management.

These features may be considered after the MVP is validated.

---

# 10. User Flow

## 10.1 Primary Student Flow

The student journey must follow this sequence:

1. Student opens the application.
2. Landing page displays the Virtual Language Lab introduction.
3. Student views available practicals.
4. Student selects Practical 3.
5. Practical introduction page opens.
6. Student reads prefix and suffix explanations.
7. Student explores root words and meanings.
8. Student starts the interactive word-building activity.
9. Student constructs words and submits answers.
10. Application displays immediate feedback.
11. Student continues through the activity.
12. Student solves multiple-choice questions.
13. Student completes fill-in-the-blank questions.
14. Student completes sentence-completion activities.
15. Application updates progress and assessment score.
16. Student completes the 20-word assignment.
17. Student finishes the assessment.
18. Application calculates the final score.
19. Result page displays performance.
20. Student may restart the practical.

## 10.2 User Flow Diagram

```mermaid
flowchart TD
    A[Open Virtual Language Lab] --> B[Landing Page]
    B --> C[Select Practical 3]
    C --> D[Introduction: Prefix and Suffix]
    D --> E[Explore Root Words and Meanings]
    E --> F[Interactive Word Building]
    F --> G[Multiple Choice Questions]
    G --> H[Fill in the Blanks]
    H --> I[Sentence Completion]
    I --> J[20-Word Assignment]
    J --> K[Complete Assessment]
    K --> L[Calculate Final Score]
    L --> M[Final Result Page]
    M --> N{Restart?}
    N -->|Yes| D
    N -->|No| O[End]
```

The final implementation may use a simpler navigation model, provided that the required learning activities remain accessible and the student journey is understandable.

---

# 11. Acceptance Criteria

The MVP will be considered complete when all the following conditions are satisfied.

## 11.1 Application Structure

- [ ] The application opens successfully in a modern browser.
- [ ] The landing page displays the application name and available practical.
- [ ] Practical 3 is accessible.
- [ ] No unfinished practical is presented as functional.
- [ ] Navigation works correctly.
- [ ] The interface is responsive on mobile, tablet, and desktop.

## 11.2 Learning Content

- [ ] Prefix and suffix definitions are displayed.
- [ ] Examples are understandable and correct.
- [ ] Root words and meanings are displayed.
- [ ] Students can explore the configured word list.
- [ ] The 20-word assignment contains exactly 20 valid entries.
- [ ] Assignment content is separate from UI components.
- [ ] The content aligns with the intended syllabus practical.

## 11.3 Interactive Activities

- [ ] Students can complete word-building exercises.
- [ ] Word-building answers are validated correctly.
- [ ] Multiple-choice questions are functional.
- [ ] Fill-in-the-blank questions are functional.
- [ ] Sentence-completion questions are functional.
- [ ] Students receive immediate feedback.
- [ ] Correct answers are displayed after incorrect submissions.
- [ ] Unanswered questions are not scored as correct.
- [ ] Students cannot accidentally submit the same question multiple times for additional points.

## 11.4 Assessment and Progress

- [ ] Progress updates after each completed activity.
- [ ] Question count remains within configured limits.
- [ ] Score calculation is correct.
- [ ] Incorrect answers do not receive points.
- [ ] The final result displays correct and incorrect answers.
- [ ] Percentage score is calculated correctly.
- [ ] Completion status is displayed.
- [ ] Restart functionality resets the attempt correctly.

## 11.5 Technical Requirements

- [ ] The application works without a database.
- [ ] The application works without authentication.
- [ ] The application works without AI services.
- [ ] No external API is required for core functionality.
- [ ] Content is maintained independently from UI components.
- [ ] Assessment logic is separated from presentation.
- [ ] Components are reusable.
- [ ] No major console errors occur during normal operation.
- [ ] The application is usable on a smartphone without horizontal scrolling.

## 11.6 Final MVP Validation

A student must be able to complete the entire practical from the landing page to the result page without encountering broken navigation, missing content, or non-functional controls.

---

# 12. Future Expansion Scope

Future development must follow a modular roadmap.

## Phase 2: Additional Syllabus Practicals

Introduce additional practicals from:

- Communication Skills (English) 7G502.
- Professional Communication 7G602.

Possible activity types include:

- Vocabulary development.
- Grammar exercises.
- Listening comprehension.
- Speaking activities.
- Reading comprehension.
- Writing practice.
- Professional communication exercises.
- Interview practice.

Each practical must have its own structured content and activity configuration.

## Phase 3: Student Progress Persistence

Introduce:

- Local progress saving.
- Resume practical functionality.
- Completed practical history.
- Student performance summaries.

Database integration should be considered only when persistent records, multi-device synchronization, or centralized academic management are required.

## Phase 4: Faculty Module

Introduce:

- Faculty authentication.
- Practical assignment.
- Student completion tracking.
- Assessment reports.
- Submission review.
- Batch management.
- Practical record maintenance.

## Phase 5: Backend and Database

Introduce a backend only when required for:

- Student accounts.
- Faculty accounts.
- Cloud progress storage.
- Academic records.
- Assignment management.
- Institutional deployment.

## Phase 6: AI-Assisted Learning

Potential AI features:

- English language chatbot.
- Context-aware grammar feedback.
- AI-based writing assistance.
- Interactive conversation practice.
- Adaptive question generation.
- Personalized learning recommendations.
- Automated evaluation of suitable writing responses.

AI features must be optional and introduced only after the core learning experience is stable.

## Phase 7: Advanced Virtual Language Laboratory

Potential features:

- Speech recognition.
- Pronunciation assessment.
- Listening exercises.
- Audio recording.
- Speaking practice.
- Interview simulation.
- Communication skill evaluation.

These features must be assessed for feasibility, privacy, cost, and technical complexity before implementation.

---

# 13. Risks and Constraints

## 13.1 Syllabus Accuracy Risk

**Risk:** Learning content may not accurately match the prescribed syllabus.

**Mitigation:**

- Verify the practical against the official syllabus.
- Keep content structured and editable.
- Avoid introducing unrelated English learning topics.
- Review word lists and answer keys before release.

## 13.2 Scope Expansion Risk

**Risk:** Adding multiple practicals, AI, backend, and faculty features during MVP development may delay delivery.

**Mitigation:**

- Implement only Practical 3.
- Maintain the excluded-feature list.
- Develop and test one module at a time.
- Add future features only through a planned phase.

## 13.3 Mobile Usability Risk

**Risk:** Desktop-oriented layouts may make activities difficult to use on smartphones.

**Mitigation:**

- Design mobile-first.
- Use responsive layouts.
- Keep buttons touch-friendly.
- Avoid excessive text density.
- Test common smartphone screen sizes.

## 13.4 Assessment Accuracy Risk

**Risk:** Incorrect answer validation or scoring may reduce student confidence.

**Mitigation:**

- Keep answer keys in structured data.
- Use a consistent scoring engine.
- Validate the result calculation.
- Test correct, incorrect, and unanswered cases.

## 13.5 Content and UI Coupling Risk

**Risk:** Hardcoded syllabus content inside UI components may make future practicals difficult to add.

**Mitigation:**

- Separate content from presentation.
- Use reusable activity components.
- Keep practical configuration independent.
- Avoid practical-specific assumptions in shared components.

## 13.6 Premature Technology Complexity Risk

**Risk:** Introducing databases, authentication, AI APIs, or advanced frameworks unnecessarily may increase development time and maintenance effort.

**Mitigation:**

- Begin with a frontend-only prototype.
- Select lightweight, free, and open-source technologies.
- Add infrastructure only when a defined requirement justifies it.

## 13.7 Future Expansion Compatibility Risk

**Risk:** The first practical may be implemented in a way that prevents reuse.

**Mitigation:**

- Define a reusable practical structure.
- Separate navigation, activities, content, and scoring.
- Avoid duplicating common activity logic.
- Keep the MVP small while designing for reasonable extension.

## 13.8 Scope and Technical Constraints

The initial project is constrained by:

- Limited development time.
- Frontend-first implementation.
- No database.
- No authentication.
- No AI dependency.
- Free or open-source technology preference.
- Mobile-first usability.
- Single practical implementation.
- Syllabus-based content accuracy.

The architecture must remain simple enough for an individual student developer to understand, modify, and extend.

---

# 14. MVP Definition of Done

The first release is complete when:

1. The Virtual Language Lab landing page is functional.
2. Practical 3 is fully implemented.
3. Prefix and suffix concepts are explained.
4. Root words and meanings are available.
5. The 20-word practical assignment is included.
6. Word-building activities are functional.
7. Multiple-choice questions are functional.
8. Fill-in-the-blank questions are functional.
9. Sentence-completion activities are functional.
10. Instant feedback is available.
11. Progress tracking works.
12. Assessment scoring works.
13. Final result page is functional.
14. Restart functionality works.
15. The application is responsive and mobile-friendly.
16. Content and UI components are separated.
17. The application works without a database, authentication, or AI.
18. All MVP acceptance criteria pass testing.

---

# 15. Implementation Guidance for AI Coding Agents

This document defines the product requirements, not the implementation technology.

Before generating source code, an AI coding agent must:

1. Read this PRD completely.
2. Identify the MVP requirements.
3. Propose a lightweight technology stack.
4. Define the project folder structure.
5. Define the practical content data structure.
6. Define reusable activity component responsibilities.
7. Define the assessment and scoring logic.
8. Identify implementation milestones.
9. Identify dependencies and potential technical risks.
10. Prepare an implementation plan for review.

The agent must not begin implementing excluded features.

The agent must not invent additional practicals or introduce AI functionality without explicit approval.

The agent must prioritize a working, testable frontend prototype over unnecessary architectural complexity.

**End of PRD.md (Original v1.0 Baseline)**

---

# 16. Updated Requirements (Phase 2+: Autonomous College, Auth, Dashboards & Practical 8)

## 16.1 Institutional Identity & Logo
- The institution is an **autonomous college**. Do not claim affiliation, approval, or certification by MSBTE or any external organization.
- Course codes `7G502` and `7G602` are used strictly as academic syllabus references.
- Display the original supplied college logo unchanged (no redrawing, recoloring, distortion, or cropping) on Login, Registration, Application Header, and Institutional Information.

## 16.2 Authentication & Role Permissions
- **Student Role:** Register via public Student Registration (never assigns `teacher` role), log in/out, view/update permitted profile fields, access Student Dashboard, complete Practical 3 & Practical 8, view own scores, evaluation status, and published teacher feedback.
- **Teacher Role:** Separate Teacher Login portal; teacher accounts are provisioned administratively (never via public registration). Teachers view registered students, student details, practical attempts, automatic scores, pending/reviewed submissions, and evaluate Practical 8 emails separately using a configurable rubric, marks, and written feedback.

## 16.3 Practical B: Professional Communication – 7G602 (Practical 8: Draft an E-mail Correctly)
- Introduction to professional email writing, structure, and etiquette.
- Four realistic workplace email-writing situations.
- Email writing workspace with `Recipient`, `Subject`, `Greeting`, `Email Body`, and `Closing`.
- Draft saving, final submission, and basic automatic field validation (explicitly not claiming to evaluate writing quality).
- Separate teacher rubric evaluation and marks/feedback per email, displayed to the respective student once published.

## 16.4 Copy-Paste Restrictions on Designated Student Writing Fields
- In designated manual writing fields (Practical 8 Subject, Greeting, Email Body, Closing, and future descriptive writing fields), disable paste/cut/copy/context-menu paste and `Ctrl+V` / `Ctrl+Shift+V` / `Cmd+V` with notice: `"Please type your answer manually. Copy-paste is disabled for this activity."`
- Keep normal typing, selection, backspace/delete, assistive technologies, login/registration/profile/search fields, and teacher feedback fields unrestricted.
- **Documented Limitation:** Client-side paste prevention is only a deterrent and cannot guarantee academic honesty against external tools, extensions, or devtools.

## 16.5 Updated Acceptance Criteria
- [ ] Supabase Auth enforces student registration (`role = 'student'`) and separate teacher login.
- [ ] Postgres RLS prevents students from reading other students' data or modifying teacher marks/feedback.
- [ ] Student Dashboard displays own subjects, practicals, progress, scores, evaluation status, and teacher feedback.
- [ ] Teacher Dashboard displays student roster, search, completion status, submissions, rubric marks entry, and feedback publishing.
- [ ] Practical 8 supports 4 workplace emails, draft saving, submission, basic validation, and copy-paste deterrent.


