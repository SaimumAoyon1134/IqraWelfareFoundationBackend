import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate";
import { authLimiter } from "../../middlewares/rateLimiter";
import * as controller from "./auth.controller";

const router = Router();

/** POST /auth/session: call once after signing in with Firebase. Rate-limited, audited. */
router.post("/session", authLimiter, controller.createSession);
router.get("/me", authenticate, controller.me);
router.post("/logout", authenticate, controller.logout);

export default router;
