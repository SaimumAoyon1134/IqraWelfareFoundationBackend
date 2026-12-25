import { vi } from "vitest";
import type { MediaStorage, StoredAsset } from "../../src/services/cloudinary.service";

/** Files that "exist" in the fake Cloudinary (what getResource can find): tests add videos here. */
const remote = new Map<string, StoredAsset>();

export const mediaStorage = {
  uploadBuffer: vi.fn(async (buffer: Buffer, opts: { kind: "image" | "raw"; publicId: string }): Promise<StoredAsset> => ({
    publicId: opts.publicId,
    format: opts.kind === "image" ? "jpg" : "pdf",
    bytes: buffer.length,
    width: opts.kind === "image" ? 1200 : undefined,
    height: opts.kind === "image" ? 800 : undefined,
  })),
  getResource: vi.fn(async (publicId: string): Promise<StoredAsset | null> => remote.get(publicId) ?? null),
  destroy: vi.fn(async (): Promise<void> => undefined),
  signVideoUpload: vi.fn((publicId: string) => ({
    uploadUrl: "https://api.cloudinary.com/v1_1/demo-cloud/video/upload",
    fields: { public_id: publicId, timestamp: 1_700_000_000, signature: "test-signature", api_key: "test-key", allowed_formats: "mp4,webm,mov" },
  })),
} satisfies MediaStorage;

/** Pretends the browser finished uploading a video to Cloudinary. */
export function setRemoteVideo(publicId: string, overrides: Partial<StoredAsset> = {}): void {
  remote.set(publicId, { publicId, format: "mp4", bytes: 1_000_000, duration: 12.5, ...overrides });
}

export function resetStorageMock(): void {
  remote.clear();
  for (const fn of Object.values(mediaStorage)) fn.mockReset();
  // mockReset removes implementations, so restore the defaults
  mediaStorage.uploadBuffer.mockImplementation(async (buffer, opts) => ({
    publicId: opts.publicId, format: opts.kind === "image" ? "jpg" : "pdf", bytes: buffer.length,
    width: opts.kind === "image" ? 1200 : undefined, height: opts.kind === "image" ? 800 : undefined,
  }));
  mediaStorage.getResource.mockImplementation(async (publicId) => remote.get(publicId) ?? null);
  mediaStorage.destroy.mockImplementation(async () => undefined);
  mediaStorage.signVideoUpload.mockImplementation((publicId) => ({
    uploadUrl: "https://api.cloudinary.com/v1_1/demo-cloud/video/upload",
    fields: { public_id: publicId, timestamp: 1_700_000_000, signature: "test-signature", api_key: "test-key", allowed_formats: "mp4,webm,mov" },
  }));
}
