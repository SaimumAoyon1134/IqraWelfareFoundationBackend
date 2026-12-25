import type { RequestHandler } from "express";
import { requireUser, verifyBearer } from "../../middlewares/authenticate";
import { sendSuccess } from "../../utils/response";
import * as service from "./auth.service";

export const createSession: RequestHandler = async (req, res) => {
  const identity = await verifyBearer(req);
  sendSuccess(res, { message: "Signed in successfully", data: await service.establishSession(identity, req) });
};

export const me: RequestHandler = async (req, res) => {
  sendSuccess(res, { message: "Profile fetched successfully", data: await service.getProfile(requireUser(req).id) });
};

export const logout: RequestHandler = async (req, res) => {
  await service.logout(requireUser(req), req);
  sendSuccess(res, { message: "Signed out successfully" });
};
