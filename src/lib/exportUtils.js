import { prepareReportTableData, sanitizeReportFilename } from './reporting.js';

const FORMULA_PREFIX_RE = /^[\s]*[=+\-@\t\r]/;

export function neutralizeSpreadsheetCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvField(value) {
  const safe = neutralizeSpreadsheetCell(value);
  const str = String(safe);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent({ columns = [], rows = [] } = {}) {
  const { headers, body } = prepareReportTableData({ columns, rows });
  if (headers.length === 0) return '';
  const headerLine = headers.map(escapeCsvField).join(',');
  const dataLines = body.map((row) => row.map(escapeCsvField).join(','));
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

function triggerBrowserDownload(blob, filename) {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportReportToCsv({ filename = 'vll-report', columns = [], rows = [] } = {}) {
  const csv = buildCsvContent({ columns, rows });
  if (!csv) {
    throw new Error('No report columns available for CSV export.');
  }
  const safeName = filename.endsWith('.csv') ? filename : sanitizeReportFilename(filename, 'csv');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerBrowserDownload(blob, safeName);
  return { filename: safeName, csv };
}

export async function buildPdfDocument({
  title = 'Academic Report',
  subtitle = '',
  summaryItems = [],
  columns = [],
  rows = [],
} = {}) {
  const { headers, body } = prepareReportTableData({ columns, rows });
  if (headers.length === 0) {
    throw new Error('No report columns available for PDF export.');
  }

  const [{ jsPDF }, autoTableMod] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const autoTable = autoTableMod.default ?? autoTableMod.autoTable;

  const orientation = headers.length > 6 ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFontSize(11);
  doc.setTextColor(27, 43, 72);
  doc.text('Government Polytechnic, Chhatrapati Sambhajinagar — Virtual Language Lab', 40, 36);

  doc.setFontSize(15);
  doc.setTextColor(17, 24, 39);
  doc.text(String(title), 40, 56);

  let nextY = 72;
  if (subtitle) {
    doc.setFontSize(9.5);
    doc.setTextColor(75, 85, 99);
    doc.text(String(subtitle), 40, nextY);
    nextY += 16;
  }

  if (Array.isArray(summaryItems) && summaryItems.length > 0) {
    const summaryText = summaryItems
      .filter((item) => item && item.label)
      .map((item) => `${item.label}: ${item.value ?? '—'}`)
      .join('   |   ');
    if (summaryText) {
      doc.setFontSize(9);
      doc.setTextColor(31, 41, 55);
      const wrapped = doc.splitTextToSize(summaryText, pageWidth - 80);
      doc.text(wrapped, 40, nextY);
      nextY += wrapped.length * 12 + 6;
    }
  }

  const safeBody = body.map((row) => row.map((cell) => String(cell ?? '—')));

  autoTable(doc, {
    startY: nextY,
    head: [headers],
    body: safeBody,
    margin: { left: 40, right: 40, bottom: 40 },
    styles: {
      fontSize: 8.5,
      cellPadding: 4,
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [27, 43, 72],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  const totalPages = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - 90, pageHeight - 20);
  }

  return doc;
}

export async function exportReportToPdf(options = {}) {
  const safeName = options.filename?.endsWith('.pdf')
    ? options.filename
    : sanitizeReportFilename(options.filename || options.title || 'vll-report', 'pdf');
  const doc = await buildPdfDocument(options);
  doc.save(safeName);
  return { filename: safeName, pageCount: doc.getNumberOfPages() };
}

function sanitizeSheetName(raw) {
  const cleaned = String(raw ?? 'Report')
    .replace(/[*?:/\\[\]]/g, ' ')
    .trim()
    .slice(0, 31);
  return cleaned || 'Report';
}

export async function buildXlsxWorkbook({
  sheetName = 'Academic Report',
  title = 'Academic Report',
  subtitle = '',
  columns = [],
  rows = [],
} = {}) {
  const { headers, body } = prepareReportTableData({ columns, rows });
  if (headers.length === 0) {
    throw new Error('No report columns available for XLSX export.');
  }

  const excelMod = await import('exceljs');
  const ExcelJS = excelMod.default ?? excelMod;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Virtual Language Lab V2';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sanitizeSheetName(sheetName));
  if (title) {
    const titleRow = sheet.addRow([neutralizeSpreadsheetCell(title)]);
    titleRow.font = { bold: true, size: 13 };
  }
  if (subtitle) {
    const subRow = sheet.addRow([neutralizeSpreadsheetCell(subtitle)]);
    subRow.font = { size: 10, color: { argb: 'FF4B5563' } };
  }
  if (title || subtitle) {
    sheet.addRow([]);
  }

  const headerRow = sheet.addRow(headers.map((h) => neutralizeSpreadsheetCell(h)));
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1B2B48' },
    };
  });

  const colWidths = headers.map((h) => String(h).length);
  for (const row of body) {
    const safeRow = row.map((cell, idx) => {
      const val = neutralizeSpreadsheetCell(cell);
      const len = String(val).length;
      if (len > colWidths[idx]) colWidths[idx] = len;
      return val;
    });
    sheet.addRow(safeRow);
  }

  sheet.columns = colWidths.map((w) => ({
    width: Math.min(45, Math.max(12, w + 4)),
  }));

  const buffer = await workbook.xlsx.writeBuffer();
  return { workbook, buffer };
}

export async function exportReportToXlsx(options = {}) {
  const safeName = options.filename?.endsWith('.xlsx')
    ? options.filename
    : sanitizeReportFilename(options.filename || options.title || 'vll-report', 'xlsx');
  const { buffer } = await buildXlsxWorkbook(options);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBrowserDownload(blob, safeName);
  return { filename: safeName, byteLength: buffer.byteLength };
}
