import { Router } from "express";
import { authenticate, requireRecentAuth } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import * as controller from "./user.controller";
import { createUserBody, idParams, listUsersQuery, updateUserBody } from "./user.validation";

const router = Router();

// Order matters: authenticate -> authorize -> fresh-login check -> validate -> handler.
// Authorization runs before validation so unauthorised callers learn nothing about the payload rules.
router.use(authenticate, authorize("users:manage"));

router.get("/", validateRequest({ query: listUsersQuery }), controller.list);
router.get("/:id", validateRequest({ params: idParams }), controller.get);
router.post("/", requireRecentAuth(), validateRequest({ body: createUserBody }), controller.create);
router.patch("/:id", requireRecentAuth(), validateRequest({ params: idParams, body: updateUserBody }), controller.update);
router.patch("/:id/activate", requireRecentAuth(), validateRequest({ params: idParams }), controller.activate);
router.patch("/:id/deactivate", requireRecentAuth(), validateRequest({ params: idParams }), controller.deactivate);
router.post("/:id/revoke-sessions", requireRecentAuth(), validateRequest({ params: idParams }), controller.revokeSessions);

export default router;
