import { describe, expect, it } from 'vitest';
import {
  REPORT_COLUMN_PRESETS,
  formatMarks,
  formatPercentage,
  formatReportStatus,
  prepareReportTableData,
  sanitizeReportFilename,
} from '../../src/lib/reporting.js';
import {
  buildCsvContent,
  buildPdfDocument,
  buildXlsxWorkbook,
  neutralizeSpreadsheetCell,
} from '../../src/lib/exportUtils.js';

describe('V6 Phase B: Reporting & Export Engine', () => {
  it('formats marks, percentages, statuses, and filenames consistently', () => {
    expect(formatMarks(null, 20)).toBe('—');
    expect(formatMarks(undefined, 20)).toBe('—');
    expect(formatMarks(16, 20)).toBe('16 / 20');
    expect(formatMarks(0, 10)).toBe('0 / 10');

    expect(formatPercentage(null)).toBe('—');
    expect(formatPercentage('')).toBe('—');
    expect(formatPercentage(80)).toBe('80%');
    expect(formatPercentage(78.5)).toBe('78.5%');

    expect(formatReportStatus('not_submitted')).toBe('Not Submitted');
    expect(formatReportStatus('pending_evaluation')).toBe('Pending Evaluation');
    expect(formatReportStatus('draft_saved')).toBe('Draft Saved');
    expect(formatReportStatus('published')).toBe('Published');
    expect(formatReportStatus(null)).toBe('—');

    expect(sanitizeReportFilename('Batch Performance 2026!', 'csv', new Date('2026-12-26T00:00:00Z'))).toBe(
      'batch-performance-2026-2026-12-26.csv',
    );
  });

  it('prepares report table data safely for empty/invalid inputs and preset columns', () => {
    expect(prepareReportTableData({ columns: null, rows: null })).toEqual({
      columns: [],
      headers: [],
      body: [],
    });

    const prepared = prepareReportTableData({
      columns: REPORT_COLUMN_PRESETS.student_personal_report,
      rows: [
        {
          subject_code: 'PC101',
          practical_number: 1,
          practical_title: 'Email Writing',
          submission_status: 'evaluated',
          evaluation_status: 'published',
          total_marks: 18,
          max_marks: 20,
          percentage: 90,
          feedback: 'Well structured.',
          published_at: '2026-12-20T10:00:00Z',
        },
        {
          subject_code: 'PC101',
          practical_number: 2,
          practical_title: 'Report Writing',
          submission_status: 'not_submitted',
          evaluation_status: 'not_evaluated',
          total_marks: null,
          max_marks: 20,
          percentage: null,
          feedback: null,
          published_at: null,
        },
      ],
    });

    expect(prepared.headers).toContain('Subject');
    expect(prepared.body[0][5]).toBe('18 / 20');
    expect(prepared.body[0][6]).toBe('90%');
    expect(prepared.body[1][5]).toBe('—');
    expect(prepared.body[1][6]).toBe('—');
  });

  it('escapes CSV special characters, handles Unicode/empty values, and blocks formula injection', () => {
    expect(neutralizeSpreadsheetCell('=CMD("calc")')).toBe("'=CMD(\"calc\")");
    expect(neutralizeSpreadsheetCell('+1+1')).toBe("'+1+1");
    expect(neutralizeSpreadsheetCell('-2+3')).toBe("'-2+3");
    expect(neutralizeSpreadsheetCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(neutralizeSpreadsheetCell('  =HYPERLINK()')).toBe("'  =HYPERLINK()");
    expect(neutralizeSpreadsheetCell(42)).toBe(42);
    expect(neutralizeSpreadsheetCell(-5)).toBe(-5);

    const csv = buildCsvContent({
      columns: [
        { key: 'name', label: 'Student Name' },
        { key: 'notes', label: 'Feedback' },
        { key: 'marks', label: 'Marks' },
      ],
      rows: [
        { name: 'आरव पाटील, Jr.', notes: '=1+1\nLine "2"', marks: 18 },
        { name: null, notes: '', marks: 0 },
      ],
    });

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"आरव पाटील, Jr."');
    expect(csv).toContain('"\'=1+1\nLine ""2"""');
    expect(csv).toContain('—,0');
  });

  it('generates multi-page PDF documents with readable headers and page numbers', async () => {
    const manyRows = Array.from({ length: 65 }, (_, i) => ({
      enrollment_number: `2400${i + 1}`,
      student_name: `Student ${i + 1}`,
      batch_name: 'CO-A',
      subject_code: 'PC101',
      practical_number: 1,
      practical_title: 'Communication Lab',
      submission_status: 'evaluated',
      evaluation_status: 'published',
      total_marks: 15,
      max_marks: 20,
      percentage: 75,
      submitted_at: '2026-12-20T10:00:00Z',
    }));

    const doc = await buildPdfDocument({
      title: 'Practical Results Report',
      subtitle: 'Academic Year 2026-27 · Batch CO-A',
      summaryItems: [{ label: 'Total Records', value: 65 }],
      columns: REPORT_COLUMN_PRESETS.admin_practical_results,
      rows: manyRows,
    });

    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    const bytes = doc.output('arraybuffer');
    expect(bytes.byteLength).toBeGreaterThan(1000);
  });

  it('generates valid XLSX workbooks preserving Unicode, empty values, and formula safety', async () => {
    const { workbook, buffer } = await buildXlsxWorkbook({
      sheetName: 'Batch/Results:2026*LongNameHere',
      title: 'Teacher Student Results',
      subtitle: 'Batch CO-A · PC101',
      columns: [
        { key: 'enrollment', label: 'Enrollment No.' },
        { key: 'name', label: 'Student Name' },
        { key: 'score', label: 'Score' },
        { key: 'remark', label: 'Remark' },
      ],
      rows: [
        { enrollment: '24001', name: 'सार्थक देशमुख', score: 19, remark: '=malicious()' },
        { enrollment: '24002', name: 'Riya', score: null, remark: '' },
      ],
    });

    expect(buffer.byteLength).toBeGreaterThan(1000);
    const sheet = workbook.worksheets[0];
    expect(sheet.name.length).toBeLessThanOrEqual(31);
    expect(sheet.name).not.toMatch(/[*?:/\\[\]]/);

    // Title (1), Subtitle (2), Blank (3), Header (4), Row 1 (5), Row 2 (6)
    expect(sheet.getRow(4).getCell(1).value).toBe('Enrollment No.');
    expect(sheet.getRow(5).getCell(2).value).toBe('सार्थक देशमुख');
    expect(sheet.getRow(5).getCell(3).value).toBe(19);
    expect(sheet.getRow(5).getCell(4).value).toBe("'=malicious()");
    expect(sheet.getRow(6).getCell(3).value).toBe('—');
  });

  it('rejects empty column definitions for PDF and XLSX exports', async () => {
    await expect(buildPdfDocument({ columns: [], rows: [] })).rejects.toThrow(/no report columns/i);
    await expect(buildXlsxWorkbook({ columns: [], rows: [] })).rejects.toThrow(/no report columns/i);
    expect(buildCsvContent({ columns: [], rows: [] })).toBe('');
  });
});
