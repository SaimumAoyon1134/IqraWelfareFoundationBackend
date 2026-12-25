import type { RequestHandler } from "express";
import { requireUser } from "../../middlewares/authenticate";
import { getValidated } from "../../middlewares/validateRequest";
import { sendSuccess } from "../../utils/response";
import * as service from "./user.service";
import type { CreateUserBody, ListUsersQuery, UpdateUserBody } from "./user.validation";

const idOf = (res: Parameters<RequestHandler>[1]) => getValidated<{ id: string }>(res, "params").id;

export const list: RequestHandler = async (_req, res) => {
  const { users, pagination } = await service.listUsers(getValidated<ListUsersQuery>(res, "query"));
  sendSuccess(res, { message: "Administrators fetched successfully", data: users, pagination });
};

export const get: RequestHandler = async (_req, res) => {
  sendSuccess(res, { message: "Administrator fetched successfully", data: await service.getUser(idOf(res)) });
};

export const create: RequestHandler = async (req, res) => {
  const actor = requireUser(req);
  const user = await service.inviteUser(req.body as CreateUserBody, { actor, req });
  sendSuccess(res, { message: "Administrator created. They can set a password with 'Forgot password' on the login page.", data: user, status: 201 });
};

export const update: RequestHandler = async (req, res) => {
  const actor = requireUser(req);
  const user = await service.updateUser(idOf(res), req.body as UpdateUserBody, { actor, req, actorPermissions: actor.permissions });
  sendSuccess(res, { message: "Administrator updated successfully", data: user });
};

export const activate: RequestHandler = async (req, res) => {
  const user = await service.setUserActive(idOf(res), true, { actor: requireUser(req), req });
  sendSuccess(res, { message: "Administrator activated", data: user });
};

export const deactivate: RequestHandler = async (req, res) => {
  const user = await service.setUserActive(idOf(res), false, { actor: requireUser(req), req });
  sendSuccess(res, { message: "Administrator deactivated", data: user });
};

export const revokeSessions: RequestHandler = async (req, res) => {
  await service.revokeUserSessions(idOf(res), { actor: requireUser(req), req });
  sendSuccess(res, { message: "All sessions revoked" });
};
