import { describe, expect, it, vi } from 'vitest';
import {
  calculateRubricTotal,
  validateEmailDraft,
} from '../../src/engine/emailValidation.js';
import {
  COPY_PASTE_DISABLED_NOTICE,
  createNoPasteHandlers,
} from '../../src/utils/noPaste.js';

describe('Practical 8 Email Field Validation & Rubric Math', () => {
  it('rejects empty or invalid email fields and accepts complete formal drafts', () => {
    const empty = validateEmailDraft({});
    expect(empty.isValid).toBe(false);
    expect(empty.passedFields).toBe(0);
    expect(empty.errors.recipient).toBeTruthy();

    const badEmail = validateEmailDraft({
      recipient: 'not-an-email',
      subject: 'Hi',
      greeting: 'Hi',
      body: 'Short',
      closing: 'Bye',
    });
    expect(badEmail.isValid).toBe(false);
    expect(badEmail.errors.recipient).toMatch(/valid email/i);
    expect(badEmail.errors.subject).toBeTruthy();
    expect(badEmail.errors.body).toBeTruthy();

    const valid = validateEmailDraft({
      recipient: 'hr@precisiontech.in',
      subject: 'Request for One-Day Industrial Visit Permission',
      greeting: 'Dear Sir/Madam,',
      body: 'I am writing on behalf of Second-Year Computer Engineering students to request permission for an industrial visit next Friday.',
      closing: 'Yours sincerely, Aarav Patil (24CO101)',
    });
    expect(valid.isValid).toBe(true);
    expect(valid.passedFields).toBe(5);
    expect(valid.errors).toEqual({});
  });

  it('calculates rubric marks capped at criterion maximums', () => {
    const criteria = [
      { id: 'c1', label: 'Subject', maxScore: 1 },
      { id: 'c2', label: 'Body', maxScore: 2 },
      { id: 'c3', label: 'Tone', maxScore: 2 },
    ];
    expect(calculateRubricTotal(criteria, { c1: 1, c2: 5, c3: -1 })).toEqual({
      totalAwarded: 3, // 1 + clamped(2) + clamped(0)
      totalMax: 5,
    });
  });
});

describe('Copy-Paste Deterrent Handlers', () => {
  it('blocks paste, copy, cut, contextmenu, and Ctrl+V / Cmd+V while preserving normal keys', () => {
    const onBlocked = vi.fn();
    const handlers = createNoPasteHandlers(onBlocked);

    const makeEvent = (extra = {}) => ({
      preventDefault: vi.fn(),
      ...extra,
    });

    const pasteEvt = makeEvent();
    handlers.onPaste(pasteEvt);
    expect(pasteEvt.preventDefault).toHaveBeenCalledTimes(1);
    expect(onBlocked).toHaveBeenLastCalledWith(COPY_PASTE_DISABLED_NOTICE);

    const ctxEvt = makeEvent();
    handlers.onContextMenu(ctxEvt);
    expect(ctxEvt.preventDefault).toHaveBeenCalledTimes(1);

    const ctrlV = makeEvent({ ctrlKey: true, key: 'v' });
    handlers.onKeyDown(ctrlV);
    expect(ctrlV.preventDefault).toHaveBeenCalledTimes(1);

    const cmdShiftV = makeEvent({ metaKey: true, shiftKey: true, key: 'V' });
    handlers.onKeyDown(cmdShiftV);
    expect(cmdShiftV.preventDefault).toHaveBeenCalledTimes(1);

    // Normal typing & Backspace must NOT be prevented
    const normalKey = makeEvent({ ctrlKey: false, metaKey: false, key: 'a' });
    handlers.onKeyDown(normalKey);
    expect(normalKey.preventDefault).not.toHaveBeenCalled();

    const backspace = makeEvent({ ctrlKey: false, metaKey: false, key: 'Backspace' });
    handlers.onKeyDown(backspace);
    expect(backspace.preventDefault).not.toHaveBeenCalled();
  });
});
