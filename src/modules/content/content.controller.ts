import type { RequestHandler, Response } from "express";
import { requireUser } from "../../middlewares/authenticate";
import { getValidated } from "../../middlewares/validateRequest";
import { sendSuccess } from "../../utils/response";
import type { ContentService, ListQuery } from "./content.service";
import type { ContentAction } from "./content.types";

const query = (res: Response) => getValidated<ListQuery>(res, "query");
const idOf = (res: Response) => getValidated<{ id: string }>(res, "params").id;
const keyOf = (res: Response) => getValidated<{ key: string }>(res, "params").key;

const TRANSITION_MESSAGES: Record<ContentAction, string> = {
  submit: "submitted for review", publish: "published", unpublish: "unpublished", archive: "archived", reject: "returned to draft",
};

/** Thin HTTP layer: all rules live in the service. `label` is used for response messages. */
export function createContentController(service: ContentService<any, any>, label: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const transition = (action: ContentAction): RequestHandler => async (req, res) => {
    const item = await service.transition(idOf(res), action, { actor: requireUser(req), req });
    sendSuccess(res, { message: `${label} ${TRANSITION_MESSAGES[action]}`, data: item });
  };

  return {
    listPublic: (async (_req, res) => {
      const { items, pagination } = await service.listPublic(query(res));
      res.set("Cache-Control", "public, max-age=30");
      sendSuccess(res, { message: `${label} fetched successfully`, data: items, pagination });
    }) as RequestHandler,

    getPublic: (async (_req, res) => {
      res.set("Cache-Control", "public, max-age=30");
      sendSuccess(res, { message: `${label} fetched successfully`, data: await service.getPublic(keyOf(res)) });
    }) as RequestHandler,

    listManage: (async (req, res) => {
      const { items, pagination } = await service.listManage(query(res), requireUser(req));
      sendSuccess(res, { message: `${label} fetched successfully`, data: items, pagination });
    }) as RequestHandler,

    getManage: (async (req, res) => {
      sendSuccess(res, { message: `${label} fetched successfully`, data: await service.getManage(idOf(res), requireUser(req)) });
    }) as RequestHandler,

    create: (async (req, res) => {
      const item = await service.create(req.body as Record<string, unknown>, { actor: requireUser(req), req });
      sendSuccess(res, { message: `${label} created successfully`, data: item, status: 201 });
    }) as RequestHandler,

    update: (async (req, res) => {
      const item = await service.update(idOf(res), req.body as Record<string, unknown>, { actor: requireUser(req), req });
      sendSuccess(res, { message: `${label} updated successfully`, data: item });
    }) as RequestHandler,

    remove: (async (req, res) => {
      await service.remove(idOf(res), { actor: requireUser(req), req });
      sendSuccess(res, { message: `${label} deleted successfully` });
    }) as RequestHandler,

    submit: transition("submit"),
    publish: transition("publish"),
    unpublish: transition("unpublish"),
    archive: transition("archive"),
    reject: transition("reject"),
  };
}

export type ContentController = ReturnType<typeof createContentController>;
