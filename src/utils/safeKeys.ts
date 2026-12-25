const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_DEPTH = 20;

/**
 * NoSQL-injection / prototype-pollution guard for JSON bodies.
 * Returns the path of the first unsafe key, or null when the value is clean.
 * Unsafe: keys starting with "$" (Mongo operators), keys containing "." (path injection),
 * __proto__/constructor/prototype, and nesting deeper than MAX_DEPTH.
 */
export function findUnsafeKey(value: unknown, path = "", depth = 0): string | null {
  if (depth > MAX_DEPTH) return path || "(root)";

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findUnsafeKey(value[i], `${path}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) {
      const here = path ? `${path}.${key}` : key;
      if (key.startsWith("$") || key.includes(".") || FORBIDDEN_KEYS.has(key)) return here;
      const hit = findUnsafeKey((value as Record<string, unknown>)[key], here, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}
