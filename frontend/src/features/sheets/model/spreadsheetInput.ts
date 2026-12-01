const INVISIBLE_CHARS = /\u200b|\u200c|\u200d|\u2060|\ufeff/g;
const SPREADSHEET_URL_ID = /\/d\/(?!e\/)([0-9a-zA-Z_-]+)/;

/** Extract a Google Sheets spreadsheet ID from a URL, or return the trimmed value unchanged. */
export function normalizeSpreadsheetInput(value: unknown): string {
  const trimmed = String(value ?? '')
    .replace(INVISIBLE_CHARS, '')
    .trim();
  if (!trimmed) return '';
  const match = trimmed.match(SPREADSHEET_URL_ID);
  return match ? match[1] : trimmed;
}
