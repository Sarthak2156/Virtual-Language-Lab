export const ENROLLMENT_TEMPLATE_EXAMPLE = `enrollment_number,batch_id
246099,CO-A
246100,CO-A
246101,CO-B`;

function splitCsvLine(line) {
  if (line.includes('\t')) {
    return line.split('\t').map((cell) => cell.trim());
  }
  const cells = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function isHeaderRow(cells) {
  const first = String(cells[0] ?? '').trim().toLowerCase();
  const second = String(cells[1] ?? '').trim().toLowerCase();
  return (
    first.includes('enrollment') ||
    first === 'roll_number' ||
    first === 'roll no' ||
    second === 'batch_id' ||
    second === 'batch' ||
    second === 'batch_name'
  );
}

/**
 * Parse minimal Admin student pre-enrollment CSV or manually pasted rows:
 *   - 1 column:  enrollment_number  (uses selected defaultBatchId)
 *   - 2 columns: enrollment_number, batch_id (or batch name)
 *
 * Validates required enrollment_number, active batch existence, intra-file
 * duplicates, and existing database duplicates.
 *
 * @param {string} rawText
 * @param {object} options
 * @param {Array<object>} [options.existingEnrollments]
 * @param {Array<object>} [options.existingProfiles]
 * @param {Array<object>} [options.batches]
 * @param {string} [options.defaultBatchId]
 * @returns {{ rows: Array<object>, summary: { total: number, valid: number, invalid: number, duplicates: number } }}
 */
export function parseEnrollmentText(
  rawText,
  {
    existingEnrollments = [],
    existingProfiles = [],
    batches = [],
    defaultBatchId = '',
  } = {},
) {
  const lines = String(rawText ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return {
      rows: [],
      summary: { total: 0, valid: 0, invalid: 0, duplicates: 0 },
    };
  }

  const existingRollSet = new Set([
    ...existingEnrollments
      .map((e) => String(e.enrollment_number ?? '').trim().toUpperCase())
      .filter(Boolean),
    ...existingProfiles
      .map((p) => String(p.roll_number ?? '').trim().toUpperCase())
      .filter(Boolean),
  ]);

  const batchById = new Map(
    batches.map((b) => [String(b.id ?? '').trim().toLowerCase(), b]),
  );
  const batchByName = new Map(
    batches.map((b) => [String(b.name ?? '').trim().toLowerCase(), b]),
  );

  const seenRolls = new Set();
  const parsedRows = [];

  lines.forEach((line, idx) => {
    const cells = splitCsvLine(line);
    if (idx === 0 && isHeaderRow(cells)) {
      return;
    }

    const enrollmentNumber = String(cells[0] ?? '').trim().toUpperCase();
    const batchRefInput = String(cells[1] ?? '').trim();

    const errors = [];
    let isDuplicate = false;

    if (!enrollmentNumber) {
      errors.push('Missing enrollment number');
    } else if (seenRolls.has(enrollmentNumber)) {
      errors.push('Duplicate enrollment number in import');
      isDuplicate = true;
    } else if (existingRollSet.has(enrollmentNumber)) {
      errors.push('Enrollment number already exists in database');
      isDuplicate = true;
    }

    if (enrollmentNumber) {
      seenRolls.add(enrollmentNumber);
    }

    let matchedBatch = null;
    if (batchRefInput) {
      const refLower = batchRefInput.toLowerCase();
      matchedBatch = batchById.get(refLower) || batchByName.get(refLower) || null;
      if (!matchedBatch) {
        errors.push(`Unknown batch "${batchRefInput}"`);
      } else if (matchedBatch.is_active === false) {
        errors.push(`Batch "${matchedBatch.name}" is inactive`);
      }
    } else if (defaultBatchId) {
      matchedBatch = batchById.get(String(defaultBatchId).trim().toLowerCase()) || null;
      if (!matchedBatch) {
        errors.push('Selected default batch was not found');
      } else if (matchedBatch.is_active === false) {
        errors.push(`Selected batch "${matchedBatch.name}" is inactive`);
      }
    } else {
      errors.push('Missing batch assignment');
    }

    parsedRows.push({
      rowNumber: idx + 1,
      enrollmentNumber,
      batchRefInput,
      batchId: matchedBatch?.id || null,
      batchName: matchedBatch?.name || batchRefInput || 'Unassigned',
      errors,
      isDuplicate,
      isValid: errors.length === 0,
    });
  });

  const valid = parsedRows.filter((r) => r.isValid).length;
  const duplicates = parsedRows.filter((r) => r.isDuplicate).length;
  const invalid = parsedRows.length - valid;

  return {
    rows: parsedRows,
    summary: {
      total: parsedRows.length,
      valid,
      invalid,
      duplicates,
    },
  };
}
