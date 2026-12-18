insert into public.practicals (
  id,
  practical_number,
  subject_code,
  subject_name,
  title,
  description,
  evaluation_type,
  max_marks,
  rubric_config,
  is_active
)
values
(
  'practical-3',
  3,
  '7G502',
  'Communication Skills (English)',
  'Formulate 20 Words Using Prefix and Suffix',
  'Learn how prefixes and suffixes change root words, practice across four interactive exercise types, and complete the 20-word assignment.',
  'automatic',
  16,
  '[]'::jsonb,
  true
),
(
  'practical-8',
  8,
  '7G602',
  'Professional Communication',
  'Draft an E-mail Correctly',
  'Write four formal workplace emails applying professional email structure, ethics, and etiquette for teacher rubric evaluation.',
  'teacher_rubric',
  20,
  '[
    {"id": "subject_recipient", "label": "Recipient & Subject Line Clarity", "maxScore": 1},
    {"id": "greeting_closing", "label": "Greeting & Professional Closing", "maxScore": 1},
    {"id": "body_etiquette", "label": "Body Structure, Clarity & Etiquette", "maxScore": 2},
    {"id": "grammar_tone", "label": "Grammar, Spelling & Formal Tone", "maxScore": 1}
  ]'::jsonb,
  true
)
on conflict (id) do update set
  practical_number = excluded.practical_number,
  subject_code = excluded.subject_code,
  subject_name = excluded.subject_name,
  title = excluded.title,
  description = excluded.description,
  evaluation_type = excluded.evaluation_type,
  max_marks = excluded.max_marks,
  rubric_config = excluded.rubric_config,
  is_active = excluded.is_active;

-- Seed Practical 3 assessment activities (IDs match practical-3.json)
insert into public.practical_activities (id, practical_id, activity_type, sort_order, title, prompt, max_marks)
values
  ('q-wb-1', 'practical-3', 'word-builder', 1, 'Word Formation 1', 'Choose a prefix to form the opposite of ''possible''.', 1),
  ('q-wb-2', 'practical-3', 'word-builder', 2, 'Word Formation 2', 'Choose a prefix meaning ''again'' to build a word from ''write''.', 1),
  ('q-wb-3', 'practical-3', 'word-builder', 3, 'Word Formation 3', 'Choose a suffix to turn the verb ''develop'' into a noun.', 1),
  ('q-wb-4', 'practical-3', 'word-builder', 4, 'Word Formation 4', 'Choose a suffix to describe someone who feels no fear.', 1),
  ('q-mcq-1', 'practical-3', 'mcq', 5, 'Multiple Choice 1', 'Where is a prefix placed in relation to a root word?', 1),
  ('q-mcq-2', 'practical-3', 'mcq', 6, 'Multiple Choice 2', 'Which prefix correctly forms the opposite of ''legal''?', 1),
  ('q-mcq-3', 'practical-3', 'mcq', 7, 'Multiple Choice 3', 'Which suffix changes the adjective ''kind'' into the noun ''kindness''?', 1),
  ('q-mcq-4', 'practical-3', 'mcq', 8, 'Multiple Choice 4', 'What does the prefix ''mis-'' mean in the word ''misunderstand''?', 1),
  ('q-fib-1', 'practical-3', 'fill-in-blank', 9, 'Fill in the Blank 1', 'Type the correct word using a prefix with the root word ''happy''.', 1),
  ('q-fib-2', 'practical-3', 'fill-in-blank', 10, 'Fill in the Blank 2', 'Type the correct word using a prefix with the root word ''correct''.', 1),
  ('q-fib-3', 'practical-3', 'fill-in-blank', 11, 'Fill in the Blank 3', 'Type the correct word using a suffix with the root word ''teach''.', 1),
  ('q-fib-4', 'practical-3', 'fill-in-blank', 12, 'Fill in the Blank 4', 'Type the correct word using a suffix with the root word ''quick''.', 1),
  ('q-sc-1', 'practical-3', 'sentence-completion', 13, 'Sentence Completion 1', 'Select the word that best completes the sentence.', 1),
  ('q-sc-2', 'practical-3', 'sentence-completion', 14, 'Sentence Completion 2', 'Select the word that best completes the sentence.', 1),
  ('q-sc-3', 'practical-3', 'sentence-completion', 15, 'Sentence Completion 3', 'Select the word that best completes the sentence.', 1),
  ('q-sc-4', 'practical-3', 'sentence-completion', 16, 'Sentence Completion 4', 'Select the word that best completes the sentence.', 1),
-- Seed Practical 8 four formal workplace email scenarios
  ('p8-email-1', 'practical-8', 'email-draft', 1, 'Situation 1: Industrial Visit Permission Request', 'Draft a formal email to the HR Manager of a manufacturing firm requesting permission for a one-day industrial visit for diploma engineering students.', 5),
  ('p8-email-2', 'practical-8', 'email-draft', 2, 'Situation 2: Leave Application to Project Guide / Supervisor', 'Draft a polite formal email to your internship supervisor requesting two days of planned leave for semester examination duties.', 5),
  ('p8-email-3', 'practical-8', 'email-draft', 3, 'Situation 3: Lab Equipment Quotation Inquiry', 'Draft a professional inquiry email to a technical supplier requesting a price quotation and warranty terms for laboratory oscilloscopes.', 5),
  ('p8-email-4', 'practical-8', 'email-draft', 4, 'Situation 4: Apology & Clarification for Delayed Report', 'Draft an ethical, accountable formal email to your team lead apologizing for a delayed technical test report and providing a clear revised timeline.', 5)
on conflict (id) do update set
  practical_id = excluded.practical_id,
  activity_type = excluded.activity_type,
  sort_order = excluded.sort_order,
  title = excluded.title,
  prompt = excluded.prompt,
  max_marks = excluded.max_marks;
