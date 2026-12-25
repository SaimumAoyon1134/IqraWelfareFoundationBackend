import { isAdminEmailAllowed } from "../../config/adminPolicy";
import mongoose, { type HydratedDocument } from "mongoose";
import { AppError } from "../../utils/AppError";
import { logger } from "../../utils/logger";
import { buildPagination, skipFor } from "../../utils/pagination";
import { escapeRegex } from "../../utils/validators";
import { identityProvider } from "../../services/identity.service";
import { recordAudit, type AuditContext } from "../audit/audit.service";
import { User, type IUser } from "./user.model";
import { toUserDto, type UserDto } from "./user.types";
import type { CreateUserBody, ListUsersQuery, UpdateUserBody } from "./user.validation";
import type { Pagination } from "../../types/api";

async function findOrThrow(id: string): Promise<HydratedDocument<IUser>> {
  const user = await User.findById(id);
  if (!user) throw AppError.notFound("Administrator not found");
  return user;
}

/**
 * The system must never be left without an active SUPER_ADMIN.
 * Defence in depth: self-demotion is already refused and only SUPER_ADMIN can change roles, so this mainly
 * guards against future code paths. Two SUPER_ADMINs demoting each other in the same instant could still race;
 * a MongoDB transaction would close that (needs a replica set, which Atlas provides).
 * mongoose.trusted: the global sanitizeFilter would otherwise neutralise our own $ne operator.
 */
async function assertAnotherActiveSuperAdmin(excludeId: string): Promise<void> {
  const others = await User.countDocuments({ role: "SUPER_ADMIN", isActive: true, _id: mongoose.trusted({ $ne: excludeId }) });
  if (others === 0) throw AppError.conflict("At least one active SUPER_ADMIN must remain");
}

export async function listUsers(q: ListUsersQuery): Promise<{ users: UserDto[]; pagination: Pagination }> {
  const filter: Record<string, unknown> = {};
  if (q.role) filter.role = q.role;
  if (q.isActive !== undefined) filter.isActive = q.isActive;
  if (q.search) {
    const pattern = new RegExp(escapeRegex(q.search), "i"); // RegExp values pass the global filter sanitiser
    filter.$or = [{ name: pattern }, { email: pattern }];
  }
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skipFor(q.page, q.limit)).limit(q.limit),
    User.countDocuments(filter),
  ]);
  return { users: users.map(toUserDto), pagination: buildPagination(q.page, q.limit, total) };
}

export async function getUser(id: string): Promise<UserDto> {
  return toUserDto(await findOrThrow(id));
}

/**
 * Invites an administrator: creates their sign-in account and their role record.
 * They set a password through the "Forgot password" email on the login page; until they verify
 * their email and (for privileged roles) enrol SMS two-step verification, the API refuses them.
 * `ctx.actor` is null only for the one-time bootstrap script.
 */
export async function inviteUser(input: CreateUserBody, ctx: AuditContext): Promise<UserDto> {
  if (!isAdminEmailAllowed(input.email)) {
    throw AppError.forbidden("Administrator accounts are limited to the configured email address", "ADMIN_EMAIL_NOT_ALLOWED");
  }
  if (await User.exists({ email: input.email })) throw AppError.conflict("An administrator with this email already exists");

  const { uid, created } = await identityProvider.ensureUser(input.email, input.name);
  try {
    const user = await User.create({
      firebaseUid: uid,
      email: input.email,
      name: input.name,
      role: input.role,
      isActive: true,
      ...(ctx.actor?.id && { createdBy: ctx.actor.id }),
    });
    await recordAudit({ action: "USER_CREATED", actor: ctx.actor, targetType: "User", targetId: String(user._id), metadata: { role: input.role }, req: ctx.req });
    return toUserDto(user);
  } catch (err) {
    // Do not leave an orphan sign-in account behind if we just created it.
    if (created) await identityProvider.deleteUser(uid).catch((e) => logger.error({ err: e }, "Failed to clean up identity"));
    throw err;
  }
}

export async function updateUser(id: string, patch: UpdateUserBody, ctx: AuditContext & { actorPermissions: readonly string[] }): Promise<UserDto> {
  const user = await findOrThrow(id);
  const roleChanging = patch.role !== undefined && patch.role !== user.role;

  if (roleChanging) {
    if (!ctx.actorPermissions.includes("roles:manage")) throw AppError.forbidden();
    if (ctx.actor?.id === id) throw AppError.conflict("You cannot change your own role");
    if (user.role === "SUPER_ADMIN") await assertAnotherActiveSuperAdmin(id);
  }

  if (patch.name !== undefined) user.name = patch.name;
  if (roleChanging && patch.role) user.role = patch.role;
  await user.save();

  await recordAudit({
    action: "USER_UPDATED", actor: ctx.actor, targetType: "User", targetId: id,
    metadata: { ...(roleChanging && { newRole: patch.role as string }), nameChanged: patch.name !== undefined },
    req: ctx.req,
  });
  return toUserDto(user);
}

export async function setUserActive(id: string, active: boolean, ctx: AuditContext): Promise<UserDto> {
  const user = await findOrThrow(id);
  if (user.isActive === active) return toUserDto(user);

  if (!active) {
    if (ctx.actor?.id === id) throw AppError.conflict("You cannot deactivate your own account");
    if (user.role === "SUPER_ADMIN") await assertAnotherActiveSuperAdmin(id);
    // Database first: from this moment every API call from this user is refused,
    // even if the identity provider call below fails.
    user.isActive = false;
    await user.save();
    await identityProvider.setDisabled(user.firebaseUid, true);
    await identityProvider.revokeSessions(user.firebaseUid);
  } else {
    await identityProvider.setDisabled(user.firebaseUid, false);
    user.isActive = true;
    await user.save();
  }

  await recordAudit({ action: active ? "USER_ACTIVATED" : "USER_DEACTIVATED", actor: ctx.actor, targetType: "User", targetId: id, req: ctx.req });
  return toUserDto(user);
}

export async function revokeUserSessions(id: string, ctx: AuditContext): Promise<void> {
  const user = await findOrThrow(id);
  await identityProvider.revokeSessions(user.firebaseUid);
  await recordAudit({ action: "SESSIONS_REVOKED", actor: ctx.actor, targetType: "User", targetId: id, req: ctx.req });
}
