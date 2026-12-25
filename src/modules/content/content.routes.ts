import { Router } from "express";
import type { RequestHandler } from "express";
import type { ZodTypeAny } from "zod";
import type { Permission } from "../../constants/permissions";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import type { ContentController } from "./content.controller";
import { idKeyParams, idParams, slugParams } from "./content.validation";
import type { ContentResource } from "./content.types";

export interface ContentRouterOptions {
  /** Permission that allows creating (default "create"; media modules use "upload"). */
  createPermission?: "create" | "upload";
  /** Replaces the default JSON create route, e.g. with a multipart upload. */
  customCreate?: RequestHandler[];
}

interface Options extends ContentRouterOptions {
  resource: ContentResource;
  publicKey: "slug" | "id";
  controller: ContentController;
  schemas: { create: ZodTypeAny; update: ZodTypeAny; publicQuery: ZodTypeAny; manageQuery: ZodTypeAny };
}

/**
 * Standard route set for a content module. Route order matters: `/manage` must be registered before `/:key`
 * (that is also why "manage" is a reserved slug).
 *
 *   Public (no login)        GET /            GET /:key
 *   Admin reads              GET /manage      GET /manage/:id          (needs <resource>:read)
 *   Admin writes             POST /           PATCH /:id               DELETE /:id
 *   Workflow                 PATCH /:id/submit | reject | publish | unpublish | archive
 */
export function createContentRouter({ resource, publicKey, controller: c, schemas, createPermission, customCreate }: Options): Router {
  const r = Router();
  const p = (action: string) => `${resource}:${action}` as Permission;

  r.get("/manage", authenticate, authorize(p("read")), validateRequest({ query: schemas.manageQuery }), c.listManage);
  r.get("/manage/:id", authenticate, authorize(p("read")), validateRequest({ params: idParams }), c.getManage);

  r.get("/", validateRequest({ query: schemas.publicQuery }), c.listPublic);
  r.get("/:key", validateRequest({ params: publicKey === "slug" ? slugParams : idKeyParams }), c.getPublic);

  r.post("/", ...(customCreate ?? [authenticate, authorize(p(createPermission ?? "create")), validateRequest({ body: schemas.create }), c.create]));
  r.patch("/:id", authenticate, authorize(p("update")), validateRequest({ params: idParams, body: schemas.update }), c.update);
  r.delete("/:id", authenticate, authorize(p("delete")), validateRequest({ params: idParams }), c.remove);

  // Fine-grained rules (own draft, current status) are enforced in the service.
  r.patch("/:id/submit", authenticate, authorize(p("update")), validateRequest({ params: idParams }), c.submit);
  for (const action of ["reject", "publish", "unpublish", "archive"] as const) {
    r.patch(`/:id/${action}`, authenticate, authorize(p("publish")), validateRequest({ params: idParams }), c[action]);
  }
  return r;
}
