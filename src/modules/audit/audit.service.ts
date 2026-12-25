import mongoose, { type ClientSession, type HydratedDocument } from "mongoose";
import type { Request } from "express";
import { AuditLog, type AuditAction, type AuditMetadata, type IAuditLog } from "./audit.model";
import { buildPagination, skipFor } from "../../utils/pagination";
import { logger } from "../../utils/logger";
import type { Pagination } from "../../types/api";
import type { ListAuditQuery } from "./audit.validation";

export interface ActorRef { id?: string; email?: string }
export interface AuditContext { actor: ActorRef | null; req?: Request }

interface AuditInput {
  action: AuditAction;
  actor?: ActorRef | null;
  targetType?: string;
  targetId?: string;
  metadata?: AuditMetadata;
  req?: Request;
}

/**
 * Best-effort write: a failing audit insert is logged loudly but does not break the user's request.
 * (Phase 5 adds a transactional variant for financial changes, where the audit row must commit with the change.)
 */
export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await AuditLog.create({
      action: input.action,
      actorId: input.actor?.id,
      actorEmail: input.actor?.email,
      targetType: input.targetType,
      targetId: input.targetId,
      metadata: input.metadata,
      ip: input.req?.ip,
      userAgent: input.req?.header("user-agent")?.slice(0, 200),
      requestId: input.req?.id,
    });
  } catch (err) {
    logger.error({ err, action: input.action }, "Failed to write audit log");
  }
}

/**
 * Transactional variant for financial changes: the audit row commits (or rolls back) together with the change.
 * Unlike recordAudit it does NOT swallow errors: if the audit row cannot be written, the whole change is undone.
 */
export async function recordAuditInSession(session: ClientSession, input: Omit<AuditInput, "req">): Promise<void> {
  await AuditLog.create(
    [{ action: input.action, actorId: input.actor?.id, actorEmail: input.actor?.email, targetType: input.targetType, targetId: input.targetId, metadata: input.metadata }],
    { session },
  );
}

export interface AuditLogDto {
  id: string;
  action: AuditAction;
  actorId: string | null;
  actorEmail: string | null;
  targetType: string | null;
  targetId: string | null;
  metadata: AuditMetadata | null;
  ip: string | null;
  requestId: string | null;
  createdAt: Date;
}

const toDto = (d: HydratedDocument<IAuditLog>): AuditLogDto => ({
  id: String(d._id),
  action: d.action,
  actorId: d.actorId ? String(d.actorId) : null,
  actorEmail: d.actorEmail ?? null,
  targetType: d.targetType ?? null,
  targetId: d.targetId ?? null,
  metadata: d.metadata ?? null,
  ip: d.ip ?? null,
  requestId: d.requestId ?? null,
  createdAt: d.createdAt,
});

export async function listAuditLogs(q: ListAuditQuery): Promise<{ logs: AuditLogDto[]; pagination: Pagination }> {
  const filter: Record<string, unknown> = {};
  if (q.action) filter.action = q.action;
  if (q.actorId) filter.actorId = q.actorId;
  if (q.from || q.to) {
    // mongoose.trusted: the global sanitizeFilter would otherwise neutralise these operators.
    // Safe here because the values are Dates produced by Zod, not raw user input.
    filter.createdAt = mongoose.trusted({ ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) });
  }
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skipFor(q.page, q.limit)).limit(q.limit),
    AuditLog.countDocuments(filter),
  ]);
  return { logs: logs.map(toDto), pagination: buildPagination(q.page, q.limit, total) };
}
