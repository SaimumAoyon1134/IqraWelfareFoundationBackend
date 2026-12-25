import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { contactLimiter } from "../../middlewares/rateLimiter";
import { validateRequest } from "../../middlewares/validateRequest";
import { idParams } from "../content/content.validation";
import * as controller from "./contact.controller";
import { contactBody, listContactQuery, updateContactStatusBody } from "./contact.validation";

/** Public: POST /contact (rate-limited, validated, honeypot). */
export const contactPublicRouter = Router();
contactPublicRouter.post("/", contactLimiter, validateRequest({ body: contactBody }), controller.submit);

/** Admin inbox: /contact-messages. Messages hold personal data, so only roles with messages:* can open them. */
export const contactAdminRouter = Router();
contactAdminRouter.use(authenticate);
contactAdminRouter.get("/", authorize("messages:read"), validateRequest({ query: listContactQuery }), controller.list);
contactAdminRouter.get("/:id", authorize("messages:read"), validateRequest({ params: idParams }), controller.get);
contactAdminRouter.patch("/:id", authorize("messages:update"), validateRequest({ params: idParams, body: updateContactStatusBody }), controller.updateStatus);
contactAdminRouter.delete("/:id", authorize("messages:delete"), validateRequest({ params: idParams }), controller.remove);
