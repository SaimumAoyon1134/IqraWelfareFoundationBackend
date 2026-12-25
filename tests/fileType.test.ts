import { describe, expect, it } from "vitest";
import { sniffFileType } from "../src/utils/fileType";
import { EXE, HTML, JPEG, PDF, PNG, SVG, WEBP } from "./helpers/files";

describe("sniffFileType", () => {
  it("recognises JPEG, PNG, WebP and PDF from their bytes", () => {
    expect(sniffFileType(JPEG)).toEqual({ mime: "image/jpeg", ext: "jpg", kind: "image" });
    expect(sniffFileType(PNG)).toEqual({ mime: "image/png", ext: "png", kind: "image" });
    expect(sniffFileType(WEBP)).toEqual({ mime: "image/webp", ext: "webp", kind: "image" });
    expect(sniffFileType(PDF)).toEqual({ mime: "application/pdf", ext: "pdf", kind: "document" });
  });

  it("rejects everything else, whatever it claims to be", () => {
    for (const bytes of [EXE, HTML, SVG, Buffer.from("GIF89a....."), Buffer.alloc(0), Buffer.from([0xff, 0xd8])]) {
      expect(sniffFileType(bytes)).toBeNull();
    }
  });

  it("does not accept look-alike or truncated headers", () => {
    expect(sniffFileType(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(8)]))).toBeNull(); // RIFF but not WebP
    expect(sniffFileType(Buffer.from("hello %PDF-1.4"))).toBeNull(); // signature must be at the very start
    expect(sniffFileType(PNG.subarray(0, 6))).toBeNull();
  });
});
