import type { RequestHandler, Response } from "express";
import { requireUser } from "../../middlewares/authenticate";
import { getValidated } from "../../middlewares/validateRequest";
import { sendSuccess } from "../../utils/response";
import * as service from "./channel.service";
import type { PaymentMethod } from "./channel.model";

const methodOf = (res: Response) => getValidated<{ method: PaymentMethod }>(res, "params").method;
type Details = Parameters<typeof service.updateChannel>[1];

export const listPublic: RequestHandler = async (_req, res) => {
  res.set("Cache-Control", "no-store"); // payment details must never be served from a stale cache
  sendSuccess(res, { message: "Donation methods fetched successfully", data: await service.listPublicMethods() });
};

export const list: RequestHandler = async (_req, res) => {
  sendSuccess(res, { message: "Payment channels fetched successfully", data: await service.listChannels() });
};

export const get: RequestHandler = async (_req, res) => {
  sendSuccess(res, { message: "Payment channel fetched successfully", data: await service.getChannel(methodOf(res)) });
};

export const create: RequestHandler = async (req, res) => {
  const data = await service.createChannel(req.body as { method: PaymentMethod; details: Details }, { actor: requireUser(req), req });
  sendSuccess(res, { message: "Payment channel created. It is hidden until a different administrator verifies it.", data, status: 201 });
};

export const update: RequestHandler = async (req, res) => {
  const data = await service.updateChannel(methodOf(res), (req.body as { details: Details }).details, { actor: requireUser(req), req });
  sendSuccess(res, { message: "Payment channel updated. It is hidden until it is verified again.", data });
};

export const verify: RequestHandler = async (req, res) => {
  sendSuccess(res, { message: "Payment channel verified and now public", data: await service.verifyChannel(methodOf(res), { actor: requireUser(req), req }) });
};

export const unverify: RequestHandler = async (req, res) => {
  sendSuccess(res, { message: "Payment channel hidden from the public", data: await service.unverifyChannel(methodOf(res), { actor: requireUser(req), req }) });
};
