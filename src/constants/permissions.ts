export const ROLES = ["SUPER_ADMIN", "ADMIN", "EDITOR", "FINANCE_ADMIN", "VIEWER"] as const;
export type Role = (typeof ROLES)[number];

/** Every permission in the system. Routes are protected by permission, never by role name. */
export const PERMISSIONS = [
  "news:create", "news:read", "news:update", "news:delete", "news:publish",
  "events:create", "events:read", "events:update", "events:delete", "events:publish",
  "activities:create", "activities:read", "activities:update", "activities:delete", "activities:publish",
  "projects:create", "projects:read", "projects:update", "projects:delete", "projects:publish",
  "notices:create", "notices:read", "notices:update", "notices:delete", "notices:publish",
  "members:create", "members:read", "members:update", "members:delete", "members:publish", "members:read-private",
  "history:create", "history:read", "history:update", "history:delete", "history:publish",
  "gallery:upload", "gallery:read", "gallery:update", "gallery:delete", "gallery:publish",
  "videos:upload", "videos:read", "videos:update", "videos:delete", "videos:publish",
  "donations:read", "donations:create", "donations:update", "donations:verify", "donations:export",
  "campaigns:create", "campaigns:read", "campaigns:update", "campaigns:delete", "campaigns:publish",
  "media:upload",
  "messages:read", "messages:update", "messages:delete",
  "channels:read", "channels:manage",
  "dashboard:read",
  "users:manage", "roles:manage", "audit:read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const CONTENT_RESOURCES = ["news", "events", "activities", "projects", "notices", "members", "history", "gallery", "videos"];
const resourceOf = (p: Permission) => p.split(":")[0] as string;
const actionOf = (p: Permission) => p.split(":")[1] as string;
const content = (actions?: string[]) =>
  PERMISSIONS.filter((p) => CONTENT_RESOURCES.includes(resourceOf(p)) && (!actions || actions.includes(actionOf(p))));
const freeze = (list: Permission[]): readonly Permission[] => Object.freeze([...list]);

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  // Everything, including administrator management, financial records and the audit log.
  SUPER_ADMIN: freeze([...PERMISSIONS]),
  // All site content incl. publishing, plus contact messages and private member details.
  // No finance, no payment channels, no user management, no audit log.
  ADMIN: freeze([...content(), "media:upload", "members:read-private", "messages:read", "messages:update", "messages:delete", "dashboard:read"]),
  // Writes drafts and edits; cannot delete or publish; no finance.
  EDITOR: freeze([...content(["create", "upload", "read", "update"]), "media:upload", "dashboard:read"]),
  // Donations and campaigns only. Cannot manage administrators or security settings.
  FINANCE_ADMIN: freeze([
    "donations:read", "donations:create", "donations:update", "donations:verify", "donations:export",
    "campaigns:create", "campaigns:read", "campaigns:update", "campaigns:delete", "campaigns:publish",
    "channels:read", "channels:manage",
    "projects:read", "dashboard:read",
  ]),
  // Read-only access to content and the dashboard.
  VIEWER: freeze([...content(["read"]), "dashboard:read"]),
};

/** Roles that must sign in with SMS two-step verification when ENFORCE_MFA is on. */
export const MFA_REQUIRED_ROLES: readonly Role[] = ["SUPER_ADMIN", "FINANCE_ADMIN"];

export const roleHasPermission = (role: Role, permission: Permission): boolean => ROLE_PERMISSIONS[role].includes(permission);
