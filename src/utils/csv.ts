/** A formula can hide behind leading whitespace, tabs or line breaks, so look past them. */
const FORMULA_START = /^\s*[=+\-@]/;

/**
 * One CSV cell. Text that a spreadsheet could run as a formula (= + - @) is prefixed with an apostrophe,
 * so a donor named "=HYPERLINK(...)" cannot attack whoever opens the export (CSV injection).
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return String(value);
  if (value instanceof Date) return value.toISOString();
  let text = String(value).replace(/\r?\n|\r/g, " ");
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (headers: string[], rows: unknown[][]): string =>
  [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
