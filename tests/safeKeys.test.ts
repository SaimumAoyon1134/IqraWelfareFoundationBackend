import { describe, expect, it } from "vitest";
import { findUnsafeKey } from "../src/utils/safeKeys";

describe("findUnsafeKey", () => {
  it("accepts ordinary payloads", () => {
    expect(findUnsafeKey({ title: "Hello $5", tags: ["a", "b"], nested: { ok: 1 } })).toBeNull();
  });
  it("flags Mongo operators at any depth", () => {
    expect(findUnsafeKey({ email: { $gt: "" } })).toBe("email.$gt");
    expect(findUnsafeKey({ list: [{ $where: "1" }] })).toBe("list[0].$where");
  });
  it("flags dotted keys", () => {
    expect(findUnsafeKey({ "a.b": 1 })).toBe("a.b");
  });
  it("flags prototype pollution keys", () => {
    expect(findUnsafeKey(JSON.parse('{"__proto__":{"admin":true}}'))).toBe("__proto__");
    expect(findUnsafeKey({ constructor: { x: 1 } })).toBe("constructor");
  });
  it("rejects excessive nesting", () => {
    let deep: Record<string, unknown> = {};
    const root = deep;
    for (let i = 0; i < 30; i++) { const next: Record<string, unknown> = {}; deep.n = next; deep = next; }
    expect(findUnsafeKey(root)).not.toBeNull();
  });
});
