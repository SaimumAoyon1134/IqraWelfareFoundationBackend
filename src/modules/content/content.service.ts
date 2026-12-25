import mongoose, { type HydratedDocument, type Model } from "mongoose";
import type { Request } from "express";
import type { Permission } from "../../constants/permissions";
import type { Pagination } from "../../types/api";
import { AppError } from "../../utils/AppError";
import { buildPagination, skipFor } from "../../utils/pagination";
import { slugTaken, uniqueSlug } from "../../utils/slug";
import { escapeRegex } from "../../utils/validators";
import { recordAudit } from "../audit/audit.service";
import * as media from "../media/media.service";
import { refsDiff, type MediaRef } from "../media/media.refs";
import type { AuthUser } from "../auth/auth.types";
import { CONTENT_TRANSITIONS, type ContentAction, type ContentBase, type ContentResource, type ContentStatus } from "./content.types";

type Filter = Record<string, unknown>;
export interface ListQuery { page: number; limit: number; search?: string | undefined; sort?: string | undefined; [key: string]: unknown }
export interface Ctx { actor: AuthUser; req?: Request | undefined }

export interface ContentConfig<TDoc extends ContentBase, TPublic> {
  resource: ContentResource;
  /** Used in messages and audit entries, e.g. "News" */
  label: string;
  model: Model<TDoc>;
  /** Publication workflow field. Projects use "publishStatus" because `status` is their operational status. */
  statusField: "status" | "publishStatus";
  /** Query parameter admins use to filter by publication status in /manage (default "status"). */
  manageStatusParam?: string;
  /** Public detail lookup: by slug or by id. */
  publicKey: "slug" | "id";
  /** Produces the slug source from validated input. Presence enables slugs for the module. */
  slugFrom?: (input: Record<string, any>) => string | undefined; // eslint-disable-line @typescript-eslint/no-explicit-any
  searchFields: string[];
  sorts: Record<string, Record<string, 1 | -1>>;
  defaultSort: string;
  /** Extra visibility rules for the public (e.g. notices hide once expired). */
  publicBaseFilter?: (now: Date) => Filter;
  /** Module filters (category, timeframe...) applied to public and admin lists. */
  queryFilter?: (q: ListQuery, now: Date) => Filter;
  /** Server-computed fields added on create (e.g. default end date, derived video URLs). Never taken from the client. */
  prepareCreate?: (input: Record<string, any>, actor: AuthUser) => Filter | Promise<Filter>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Which media files the item uses. They must be the caller's own unused uploads, are claimed on save, and are deleted from storage when replaced or when the item is deleted. */
  mediaRefs?: (data: Record<string, any>) => MediaRef[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Extra checks on the full data before saving (e.g. a referenced event must exist). Throw to refuse. */
  beforeSave?: (data: Record<string, any>, ctx: Ctx) => Promise<void>; // eslint-disable-line @typescript-eslint/no-explicit-any
  toPublic: (doc: HydratedDocument<TDoc>) => TPublic;
  /** Fields removed from admin responses unless the caller has `privatePermission`. */
  privateFields?: string[];
  privatePermission?: Permission;
  /** Runs before deletion; throw to block (e.g. projects with donations, media cleanup). */
  beforeDelete?: (doc: HydratedDocument<TDoc>) => Promise<void>;
}

/** Combines filter fragments with $and, skipping empty ones. */
const and = (...clauses: Array<Filter | undefined>): Filter => {
  const real = clauses.filter((c): c is Filter => c !== undefined && Object.keys(c).length > 0);
  if (real.length === 0) return {};
  return real.length === 1 ? (real[0] as Filter) : { $and: real };
};

/**
 * The shared engine behind news, events, activities, projects, notices, members and history.
 * Security rules live here once, not six times:
 *  - public reads only ever see PUBLISHED items; drafts answer 404, never 403 (no existence leak)
 *  - users without `<resource>:publish` may edit only their OWN drafts (ownership / IDOR check)
 *  - status changes are atomic and only follow the allowed transitions
 *  - clients can never set status, author, publication fields or slug collisions
 */
export function createContentService<TDoc extends ContentBase, TPublic>(cfg: ContentConfig<TDoc, TPublic>) {
  const sf = cfg.statusField;
  const perm = (action: string) => `${cfg.resource}:${action}` as Permission;
  const can = (actor: AuthUser, action: string) => actor.permissions.includes(perm(action));
  const includePrivate = (actor: AuthUser) => !cfg.privatePermission || actor.permissions.includes(cfg.privatePermission);

  const searchClause = (q: ListQuery): Filter | undefined => {
    if (!q.search) return undefined;
    const re = new RegExp(escapeRegex(q.search), "i"); // RegExp values pass the global filter sanitiser
    return { $or: cfg.searchFields.map((f) => ({ [f]: re })) };
  };

  /** "updated" (most recently edited first, drafts included) exists for every module: the admin lists use it. */
  const UPDATED_FIRST: Record<string, 1 | -1> = { updatedAt: -1 };
  const sortFor = (q: ListQuery) => (q.sort === "updated" ? UPDATED_FIRST : cfg.sorts[q.sort ?? cfg.defaultSort] ?? (cfg.sorts[cfg.defaultSort] as Record<string, 1 | -1>));

  const toAdmin = (doc: HydratedDocument<TDoc>, withPrivate: boolean): Record<string, unknown> => {
    const { _id, ...rest } = doc.toObject({ versionKey: false }) as Record<string, unknown>;
    for (const key of ["createdBy", "updatedBy", "publishedBy"]) if (rest[key]) rest[key] = String(rest[key]);
    if (!withPrivate) for (const f of cfg.privateFields ?? []) delete rest[f];
    return { id: String(_id), ...rest };
  };

  async function findOrThrow(id: string): Promise<HydratedDocument<TDoc>> {
    const doc = await cfg.model.findById(id);
    if (!doc) throw AppError.notFound(`${cfg.label} not found`);
    return doc;
  }

  /** Publishers may edit anything. Everyone else: only their own items, and only while still a draft. */
  function assertCanModify(doc: HydratedDocument<TDoc>, actor: AuthUser): void {
    if (can(actor, "publish")) return;
    const own = String(doc.createdBy) === actor.id;
    if (own && doc.get(sf) === "DRAFT") return;
    throw AppError.forbidden(own ? "This item is no longer a draft and can only be edited by a publisher" : "You can only edit your own drafts");
  }

  async function list(q: ListQuery, base: Filter | undefined) {
    const now = new Date();
    const filter = and(base, cfg.queryFilter?.(q, now), searchClause(q));
    const [docs, total] = await Promise.all([
      cfg.model.find(filter as never).sort(sortFor(q)).skip(skipFor(q.page, q.limit)).limit(q.limit),
      cfg.model.countDocuments(filter as never),
    ]);
    return { docs, pagination: buildPagination(q.page, q.limit, total) satisfies Pagination };
  }

  const publicBase = (now: Date): Filter => and({ [sf]: "PUBLISHED" }, cfg.publicBaseFilter?.(now));

  return {
    // ---------------- public ----------------
    async listPublic(q: ListQuery): Promise<{ items: TPublic[]; pagination: Pagination }> {
      const { docs, pagination } = await list(q, publicBase(new Date()));
      return { items: docs.map(cfg.toPublic), pagination };
    },

    async getPublic(key: string): Promise<TPublic> {
      const keyFilter = cfg.publicKey === "slug" ? { slug: key } : { _id: key };
      const doc = await cfg.model.findOne(and(keyFilter, publicBase(new Date())) as never);
      if (!doc) throw AppError.notFound(`${cfg.label} not found`);
      return cfg.toPublic(doc);
    },

    // ---------------- admin reads ----------------
    async listManage(q: ListQuery, actor: AuthUser) {
      const statusParam = cfg.manageStatusParam ?? "status";
      const status = q[statusParam] as ContentStatus | undefined;
      const { docs, pagination } = await list(q, status ? { [sf]: status } : undefined);
      return { items: docs.map((d) => toAdmin(d, includePrivate(actor))), pagination };
    },

    async getManage(id: string, actor: AuthUser) {
      return toAdmin(await findOrThrow(id), includePrivate(actor));
    },

    // ---------------- writes ----------------
    async create(input: Record<string, any>, ctx: Ctx) { // eslint-disable-line @typescript-eslint/no-explicit-any
      let slug: string | undefined;
      if (cfg.slugFrom) {
        if (input.slug) {
          if (await slugTaken(cfg.model, input.slug)) throw AppError.conflict("This slug is already in use");
          slug = input.slug;
        } else {
          slug = await uniqueSlug(cfg.model, cfg.slugFrom(input) ?? "item");
        }
      }
      const data = { ...input, ...((await cfg.prepareCreate?.(input, ctx.actor)) ?? {}) };
      await cfg.beforeSave?.(data, ctx);
      const refs = cfg.mediaRefs?.(data) ?? [];
      await media.assertAttachable(refs, ctx.actor);

      // Server-controlled fields come LAST so a client can never override them.
      const doc = await cfg.model.create({
        ...data,
        ...(slug && { slug }),
        createdBy: ctx.actor.id,
        updatedBy: ctx.actor.id,
        [sf]: "DRAFT",
      } as unknown as TDoc); // (not `as never`: that would select Mongoose's array overload of create)
      try {
        await media.attach(refs, { resource: cfg.resource, id: String(doc._id) });
      } catch (err) {
        await doc.deleteOne();
        throw err;
      }
      await recordAudit({ action: "CONTENT_CREATED", actor: ctx.actor, targetType: cfg.label, targetId: String(doc._id), metadata: { resource: cfg.resource }, req: ctx.req });
      return toAdmin(doc, includePrivate(ctx.actor));
    },

    async update(id: string, patch: Record<string, any>, ctx: Ctx) { // eslint-disable-line @typescript-eslint/no-explicit-any
      const doc = await findOrThrow(id);
      assertCanModify(doc, ctx.actor);
      if (patch.slug !== undefined && patch.slug !== doc.slug && (await slugTaken(cfg.model, patch.slug, id))) {
        throw AppError.conflict("This slug is already in use");
      }

      const current = doc.toObject() as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      const merged = { ...current, ...patch };
      await cfg.beforeSave?.(merged, ctx);
      const before = cfg.mediaRefs?.(current) ?? [];
      const after = cfg.mediaRefs?.(merged) ?? [];
      const added = refsDiff(after, before);
      const removed = refsDiff(before, after);

      await media.assertAttachable(added, ctx.actor);
      await media.attach(added, { resource: cfg.resource, id });
      try {
        doc.set(patch);
        doc.set("updatedBy", ctx.actor.id);
        await doc.save();
      } catch (err) {
        await media.detach(added); // the new files go back to "unused"
        throw err;
      }
      await media.release(removed); // replaced files are deleted from storage

      await recordAudit({
        action: "CONTENT_UPDATED", actor: ctx.actor, targetType: cfg.label, targetId: id,
        metadata: { resource: cfg.resource, fields: Object.keys(patch).join(",") }, // field names only, never content
        req: ctx.req,
      });
      return toAdmin(doc, includePrivate(ctx.actor));
    },

    async transition(id: string, action: ContentAction, ctx: Ctx) {
      const rule = CONTENT_TRANSITIONS[action];
      if (!can(ctx.actor, rule.permission)) throw AppError.forbidden();

      const doc = await findOrThrow(id);
      if (action === "submit") assertCanModify(doc, ctx.actor);

      const from = doc.get(sf) as ContentStatus;
      if (!rule.from.includes(from)) throw AppError.conflict(`Cannot ${action} an item that is ${from.toLowerCase().replace("_", " ")}`);

      const set: Filter = { [sf]: rule.to, updatedBy: ctx.actor.id };
      if (action === "publish") {
        if (!doc.publishedAt) set.publishedAt = new Date(); // first publication date is kept across unpublish/republish
        set.publishedBy = ctx.actor.id;
      }
      // Atomic: only succeeds if nobody changed the status since we read it.
      const updated = await cfg.model.findOneAndUpdate(
        { _id: id, [sf]: mongoose.trusted({ $in: rule.from }) } as never,
        { $set: set } as never,
        { new: true },
      );
      if (!updated) throw AppError.conflict("This item was changed by someone else. Reload and try again");

      await recordAudit({
        action: "CONTENT_STATUS_CHANGED", actor: ctx.actor, targetType: cfg.label, targetId: id,
        metadata: { resource: cfg.resource, action, from, to: rule.to }, req: ctx.req,
      });
      return toAdmin(updated, includePrivate(ctx.actor));
    },

    async remove(id: string, ctx: Ctx): Promise<void> {
      const doc = await findOrThrow(id);
      const refs = cfg.mediaRefs?.(doc.toObject() as Record<string, any>) ?? []; // eslint-disable-line @typescript-eslint/no-explicit-any
      await cfg.beforeDelete?.(doc);
      await doc.deleteOne();
      await media.release(refs); // files are deleted from Cloudinary as well
      await recordAudit({ action: "CONTENT_DELETED", actor: ctx.actor, targetType: cfg.label, targetId: id, metadata: { resource: cfg.resource }, req: ctx.req });
    },
  };
}

export type ContentService<TDoc extends ContentBase = ContentBase, TPublic = unknown> = ReturnType<typeof createContentService<TDoc, TPublic>>;
