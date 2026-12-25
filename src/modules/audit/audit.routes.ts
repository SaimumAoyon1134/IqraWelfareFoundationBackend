import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import * as controller from "./audit.controller";
import { listAuditQuery } from "./audit.validation";

const router = Router();
router.use(authenticate);
router.get("/", authorize("audit:read"), validateRequest({ query: listAuditQuery }), controller.list);
export default router;
