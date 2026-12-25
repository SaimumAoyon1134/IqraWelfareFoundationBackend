import { Router } from "express";
import { authenticate, requireRecentAuth } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import * as controller from "./channel.controller";
import { createChannelBody, methodParams, updateChannelBody } from "./channel.validation";

/** Public: GET /donation-methods returns verified channels only. */
export const donationMethodsRouter = Router();
donationMethodsRouter.get("/", controller.listPublic);

/** Admin: /payment-channels. Every change needs a recent sign-in and is audited with masked values. */
export const channelAdminRouter = Router();
channelAdminRouter.use(authenticate);
channelAdminRouter.get("/", authorize("channels:read"), controller.list);
channelAdminRouter.get("/:method", authorize("channels:read"), validateRequest({ params: methodParams }), controller.get);
channelAdminRouter.post("/", authorize("channels:manage"), requireRecentAuth(), validateRequest({ body: createChannelBody }), controller.create);
channelAdminRouter.patch("/:method", authorize("channels:manage"), requireRecentAuth(), validateRequest({ params: methodParams, body: updateChannelBody }), controller.update);
channelAdminRouter.patch("/:method/verify", authorize("channels:manage"), requireRecentAuth(), validateRequest({ params: methodParams }), controller.verify);
channelAdminRouter.patch("/:method/unverify", authorize("channels:manage"), requireRecentAuth(), validateRequest({ params: methodParams }), controller.unverify);
