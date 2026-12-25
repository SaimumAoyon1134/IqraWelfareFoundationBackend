export interface SniffedFile {
  mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  ext: "jpg" | "png" | "webp" | "pdf";
  kind: "image" | "document";
}

const ascii = (b: Uint8Array, from: number, to: number): string => String.fromCharCode(...b.subarray(from, to));
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Identifies a file from its first bytes, ignoring the filename and the client-declared type (both are attacker-controlled).
 * Only JPEG, PNG, WebP and PDF are recognised. SVG (can carry script), GIF, executables and HTML all return null.
 */
export function sniffFileType(b: Uint8Array): SniffedFile | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg", kind: "image" };
  if (b.length >= 8 && PNG.every((byte, i) => b[i] === byte)) return { mime: "image/png", ext: "png", kind: "image" };
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return { mime: "image/webp", ext: "webp", kind: "image" };
  if (b.length >= 5 && ascii(b, 0, 5) === "%PDF-") return { mime: "application/pdf", ext: "pdf", kind: "document" };
  return null;
}
