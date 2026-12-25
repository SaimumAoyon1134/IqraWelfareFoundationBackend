import type { RequestHandler } from "express";
import { requireUser } from "../../middlewares/authenticate";
import { getValidated } from "../../middlewares/validateRequest";
import { sendSuccess } from "../../utils/response";
import * as service from "./contact.service";
import type { ContactBody, ListContactQuery } from "./contact.validation";

const idOf = (res: Parameters<RequestHandler>[1]) => getValidated<{ id: string }>(res, "params").id;

export const submit: RequestHandler = async (req, res) => {
  await service.submitContact(req.body as ContactBody, req);
  sendSuccess(res, { message: "Thank you. Your message has been received.", status: 201 });
};

export const list: RequestHandler = async (_req, res) => {
  const { items, pagination } = await service.listMessages(getValidated<ListContactQuery>(res, "query"));
  sendSuccess(res, { message: "Messages fetched successfully", data: items, pagination });
};

export const get: RequestHandler = async (_req, res) => {
  sendSuccess(res, { message: "Message fetched successfully", data: await service.getMessage(idOf(res)) });
};

export const updateStatus: RequestHandler = async (req, res) => {
  const { status } = req.body as { status: Parameters<typeof service.updateStatus>[1] };
  sendSuccess(res, { message: "Message updated", data: await service.updateStatus(idOf(res), status, { actor: requireUser(req), req }) });
};

export const remove: RequestHandler = async (req, res) => {
  await service.deleteMessage(idOf(res), { actor: requireUser(req), req });
  sendSuccess(res, { message: "Message deleted" });
};
