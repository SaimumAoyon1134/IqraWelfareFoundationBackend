import { describe, expect, it } from "vitest";
import { PERMISSIONS, ROLES, ROLE_PERMISSIONS, roleHasPermission } from "../src/constants/permissions";

describe("role permissions", () => {
  it("only references permissions that exist", () => {
    for (const role of ROLES) for (const p of ROLE_PERMISSIONS[role]) expect(PERMISSIONS).toContain(p);
  });

  it("gives SUPER_ADMIN every permission", () => {
    expect([...ROLE_PERMISSIONS.SUPER_ADMIN].sort()).toEqual([...PERMISSIONS].sort());
  });

  it("keeps administrator, role and audit powers exclusive to SUPER_ADMIN", () => {
    for (const role of ROLES.filter((r) => r !== "SUPER_ADMIN")) {
      for (const p of ["users:manage", "roles:manage", "audit:read"] as const) expect(roleHasPermission(role, p)).toBe(false);
    }
  });

  it("lets ADMIN run content but not touch finance", () => {
    expect(roleHasPermission("ADMIN", "news:publish")).toBe(true);
    expect(roleHasPermission("ADMIN", "gallery:upload")).toBe(true);
    expect(roleHasPermission("ADMIN", "donations:read")).toBe(false);
    expect(roleHasPermission("ADMIN", "campaigns:read")).toBe(false);
  });

  it("lets EDITOR draft and edit but not publish, delete or see finance", () => {
    expect(roleHasPermission("EDITOR", "news:create")).toBe(true);
    expect(roleHasPermission("EDITOR", "news:update")).toBe(true);
    expect(roleHasPermission("EDITOR", "news:publish")).toBe(false);
    expect(roleHasPermission("EDITOR", "news:delete")).toBe(false);
    expect(roleHasPermission("EDITOR", "donations:read")).toBe(false);
  });

  it("limits FINANCE_ADMIN to money and read-only projects", () => {
    expect(roleHasPermission("FINANCE_ADMIN", "donations:verify")).toBe(true);
    expect(roleHasPermission("FINANCE_ADMIN", "donations:export")).toBe(true);
    expect(roleHasPermission("FINANCE_ADMIN", "news:create")).toBe(false);
    expect(roleHasPermission("FINANCE_ADMIN", "projects:update")).toBe(false);
  });

  it("keeps VIEWER strictly read-only", () => {
    for (const p of ROLE_PERMISSIONS.VIEWER) expect(p.endsWith(":read")).toBe(true);
    expect(roleHasPermission("VIEWER", "donations:read")).toBe(false);
  });

  it("limits contact messages and private member details to ADMIN and SUPER_ADMIN", () => {
    for (const p of ["messages:read", "messages:update", "messages:delete", "members:read-private"] as const) {
      expect(roleHasPermission("ADMIN", p)).toBe(true);
      for (const role of ["EDITOR", "FINANCE_ADMIN", "VIEWER"] as const) expect(roleHasPermission(role, p)).toBe(false);
    }
  });

  it("limits payment channels to FINANCE_ADMIN and SUPER_ADMIN", () => {
    for (const p of ["channels:read", "channels:manage"] as const) {
      expect(roleHasPermission("FINANCE_ADMIN", p)).toBe(true);
      expect(roleHasPermission("SUPER_ADMIN", p)).toBe(true);
      for (const role of ["ADMIN", "EDITOR", "VIEWER"] as const) expect(roleHasPermission(role, p)).toBe(false);
    }
  });

  it("keeps donation verification, export and campaigns with FINANCE_ADMIN and SUPER_ADMIN", () => {
    for (const p of ["donations:read", "donations:verify", "donations:export", "campaigns:create", "campaigns:publish"] as const) {
      expect(roleHasPermission("FINANCE_ADMIN", p)).toBe(true);
      expect(roleHasPermission("SUPER_ADMIN", p)).toBe(true);
      for (const role of ["ADMIN", "EDITOR", "VIEWER"] as const) expect(roleHasPermission(role, p)).toBe(false);
    }
  });

  it("has no way to delete donation records", () => {
    expect(PERMISSIONS.some((p) => p === ("donations:delete" as string))).toBe(false);
  });
});
