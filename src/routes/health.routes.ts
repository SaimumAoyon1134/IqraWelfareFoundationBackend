import { Router } from "express";
import { getHealth } from "../services/health.service";
import { sendSuccess } from "../utils/response";

const router = Router();

/** GET /api/v1/health: for load balancers and uptime monitors. 503 when the database is down. */
router.get("/", (_req, res) => {
  const health = getHealth();
  if (health.status === "ok") {
    sendSuccess(res, { message: "Service is healthy", data: health });
    return;
  }
  res.status(503).json({ success: false, message: "Service is degraded", data: health, errors: [] });
});

export default router;
