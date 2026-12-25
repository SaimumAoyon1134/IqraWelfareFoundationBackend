import type { MediaKind } from "./media.model";

/** `url`, when the client supplied one, must equal the URL this API issued for the file. */
export interface MediaRef { publicId: string; kind: MediaKind; url?: string }
export interface RefSpec { path: string; kind: MediaKind }

/**
 * Builds the `mediaRefs` function a content module declares: which fields of its data hold media,
 * and of what kind. Duplicates inside one item are collapsed.
 */
export const refsFrom =
  (specs: RefSpec[]) =>
  (data: Record<string, any>): MediaRef[] => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const seen = new Set<string>();
    const out: MediaRef[] = [];
    for (const { path, kind } of specs) {
      const value = data[path];
      for (const item of Array.isArray(value) ? value : value ? [value] : []) {
        const id = item?.publicId;
        if (typeof id === "string" && !seen.has(id)) {
          seen.add(id);
          out.push({ publicId: id, kind, ...(typeof item.url === "string" && { url: item.url }) });
        }
      }
    }
    return out;
  };

/** Items present in `a` but not in `b`. */
export const refsDiff = (a: MediaRef[], b: MediaRef[]): MediaRef[] => a.filter((x) => !b.some((y) => y.publicId === x.publicId));
