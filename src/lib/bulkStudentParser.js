import { EMAIL_REGEX, normalizeEmail, normalizeEnrollment } from './validation.js';

const ENROLLMENT_REGEX = /^[A-Z0-9][A-Z0-9/_-]{2,31}$/;

function splitDelimitedLine(line, delimiter) {
  if (delimiter === '\t') {
    return line.split('\t').map((cell) => cell.trim());
  }
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function mapHeaderName(raw) {
  const key = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['enrollment_number', 'enrollment', 'enrollment_no', 'roll_number', 'roll_no', 'roll'].includes(key)) {
    return 'enrollmentNumber';
  }
  if (['full_name', 'name', 'student_name'].includes(key)) {
    return 'fullName';
  }
  if (['email', 'email_address', 'mail'].includes(key)) {
    return 'email';
  }
  if (['department', 'branch', 'dept'].includes(key)) {
    return 'department';
  }
  if (['batch', 'batch_id', 'batch_name'].includes(key)) {
    return 'batch';
  }
  return null;
}

/**
 * Parse CSV file, pasted Excel rows, or manual enrollment numbers.
 * Supports single-column enrollment lists (e.g. CO24001\nCO24002 or CO24001, CO24002)
 * as well as optional multi-column CSVs. Student name/email/department are optional.
 */
export function parseBulkStudentText(rawText, { batches = [], defaultBatchId = '', existingProfiles = [] } = {}) {
  const lines = String(rawText ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { rows: [], validCount: 0, invalidCount: 0 };
  }

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const firstCells = splitDelimitedLine(lines[0], delimiter);
  const mappedHeaders = firstCells.map(mapHeaderName);
  const hasHeader = mappedHeaders.some((h) => h !== null);

  // Detect single-line comma-separated enrollment list (e.g. "CO24001, CO24002, CO24003")
  const isSingleLineEnrollmentList =
    !hasHeader &&
    lines.length === 1 &&
    delimiter === ',' &&
    firstCells.length > 1 &&
    firstCells.every((c) => ENROLLMENT_REGEX.test(normalizeEnrollment(c)));

  let entries = [];
  if (isSingleLineEnrollmentList) {
    entries = firstCells.map((cell, idx) => ({
      rowNumber: idx + 1,
      enrollmentNumber: normalizeEnrollment(cell),
      fullName: '',
      email: '',
      department: '',
      batchInput: '',
    }));
  } else {
    const columnMap = hasHeader
      ? mappedHeaders
      : ['enrollmentNumber', 'fullName', 'email', 'department', 'batch'];
    const startIndex = hasHeader ? 1 : 0;

    for (let i = startIndex; i < lines.length; i += 1) {
      const cells = splitDelimitedLine(lines[i], delimiter);
      if (cells.every((c) => !c)) continue;

      const item = {
        rowNumber: i + 1,
        enrollmentNumber: '',
        fullName: '',
        email: '',
        department: '',
        batchInput: '',
      };

      columnMap.forEach((field, idx) => {
        if (!field || idx >= cells.length) return;
        const val = cells[idx] ?? '';
        if (field === 'enrollmentNumber') item.enrollmentNumber = normalizeEnrollment(val);
        else if (field === 'fullName') item.fullName = val.trim();
        else if (field === 'email') item.email = normalizeEmail(val);
        else if (field === 'department') item.department = val.trim();
        else if (field === 'batch') item.batchInput = val.trim();
      });
      entries.push(item);
    }
  }

  const activeBatches = batches.filter((b) => b.is_active !== false);
  const batchById = new Map(activeBatches.map((b) => [b.id, b]));
  const batchByName = new Map(activeBatches.map((b) => [b.name.trim().toLowerCase(), b]));

  const existingEnrollments = new Set(
    existingProfiles
      .filter((p) => p.enrollment_number)
      .map((p) => normalizeEnrollment(p.enrollment_number)),
  );
  const existingEmails = new Set(
    existingProfiles
      .filter((p) => p.email)
      .map((p) => normalizeEmail(p.email)),
  );

  const seenEnrollments = new Set();
  const seenEmails = new Set();
  const rows = [];

  for (const item of entries) {
    const record = {
      ...item,
      defaultPassword: item.enrollmentNumber,
      batchId: '',
      batchLabel: '',
      status: 'valid',
      errors: [],
    };

    if (!record.enrollmentNumber || record.enrollmentNumber.includes('@') || !ENROLLMENT_REGEX.test(record.enrollmentNumber)) {
      record.errors.push('Invalid enrollment number (min 3 alphanumeric characters)');
    } else if (existingEnrollments.has(record.enrollmentNumber)) {
      record.errors.push('Account already exists');
    } else if (seenEnrollments.has(record.enrollmentNumber)) {
      record.errors.push('Duplicate enrollment number');
    }

    if (record.email) {
      if (!EMAIL_REGEX.test(record.email) || record.email.endsWith('@students.vll.internal')) {
        record.errors.push('Invalid email address');
      } else if (existingEmails.has(record.email)) {
        record.errors.push('Email already exists');
      } else if (seenEmails.has(record.email)) {
        record.errors.push('Duplicate email in import');
      }
    }

    if (record.batchInput) {
      const matched = batchById.get(record.batchInput) ?? batchByName.get(record.batchInput.toLowerCase());
      if (!matched) {
        record.errors.push(`Unknown or inactive batch "${record.batchInput}"`);
      } else {
        record.batchId = matched.id;
        record.batchLabel = matched.name;
      }
    } else if (defaultBatchId) {
      const defBatch = batchById.get(defaultBatchId);
      if (!defBatch) {
        record.errors.push('Selected target batch is inactive or invalid');
      } else {
        record.batchId = defBatch.id;
        record.batchLabel = defBatch.name;
      }
    } else {
      record.errors.push('Select a Default Target Batch');
    }

    if (record.enrollmentNumber) seenEnrollments.add(record.enrollmentNumber);
    if (record.email) seenEmails.add(record.email);

    record.status = record.errors.length === 0 ? 'valid' : 'invalid';
    rows.push(record);
  }

  const validCount = rows.filter((r) => r.status === 'valid').length;
  return {
    rows,
    validCount,
    invalidCount: rows.length - validCount,
  };
}

export function buildCredentialsCsv(results) {
  const header = 'enrollment_number,initial_password,batch,status,error';
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = (results ?? []).map((r) =>
    [r.enrollmentNumber, r.enrollmentNumber, r.batchName ?? '', r.status, r.error ?? ''].map(escape).join(','),
  );
  return [header, ...lines].join('\n');
}
