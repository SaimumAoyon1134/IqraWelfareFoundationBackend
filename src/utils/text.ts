const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
/** Anything that looks like an HTML tag, comment or doctype. */
const HTML_LIKE = /<\/?[a-zA-Z!][^>]*>?/;

/** Normalises user text: unified newlines, no control characters, trimmed; single-line fields lose line breaks. */
export function normalizeText(value: string, multiline: boolean): string {
  let s = value.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS, "").trim();
  if (!multiline) s = s.replace(/\s*\n\s*/g, " ");
  else s = s.replace(/\n{3,}/g, "\n\n");
  return s;
}

export const containsHtml = (value: string): boolean => HTML_LIKE.test(value);

/** Paragraphs are separated by a blank line. */
export const toParagraphs = (value: string): string[] => value.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

export const truncate = (value: string, max: number): string => (value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`);

/** "01712345678" -> "****5678". Used so audit logs can show WHAT changed without storing full payment numbers. */
export const maskValue = (value: string): string => (value.length <= 4 ? "****" : `****${value.slice(-4)}`);
