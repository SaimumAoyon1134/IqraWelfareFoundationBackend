/** URL-safe ASCII slug from a title. Returns "" when nothing usable remains (e.g. only Bangla text). */
export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** "manage" is the admin listing path, so it can never be a slug. */
export const RESERVED_SLUGS = new Set(["manage"]);
