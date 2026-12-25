import express, { Router } from "express";
import { authenticate, requireRecentAuth } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { callbackLimiter, checkoutLimiter, statusLimiter } from "../../middlewares/rateLimiter";
import { validateRequest } from "../../middlewares/validateRequest";
import { idParams } from "../content/content.validation";
import * as controller from "./donation.controller";
import { callbackBody, checkoutBody, exportQuery, historyQuery, listDonationsQuery, reportQuery, transactionParams } from "./donation.validation";

const router = Router();
const form = express.urlencoded({ extended: false, limit: "20kb" }); // the gateway posts HTML-form data

// ---------------- public ----------------
router.post("/checkout", checkoutLimiter, validateRequest({ body: checkoutBody }), controller.checkout);
router.get("/status/:transactionId", statusLimiter, validateRequest({ params: transactionParams }), controller.status);
router.get("/history", validateRequest({ query: historyQuery }), controller.history);
router.get("/stats", controller.stats);

// ---------------- payment gateway callbacks ----------------
// Public on purpose (the gateway and the donor's browser call them), exempt from the browser-origin check in app.ts,
// and harmless to forge: they only trigger OUR server-to-server check with the gateway.
for (const kind of ["success", "fail", "cancel", "ipn"] as const) {
  router.post(`/gateway/${kind}`, callbackLimiter, form, validateRequest({ body: callbackBody }), controller.callback(kind));
}

// ---------------- finance administrators ----------------
// Static paths first, then /:id.
router.get("/", authenticate, authorize("donations:read"), validateRequest({ query: listDonationsQuery }), controller.list);
router.get("/reports", authenticate, authorize("donations:read"), validateRequest({ query: reportQuery }), controller.report);
router.get("/export", authenticate, authorize("donations:export"), requireRecentAuth(), validateRequest({ query: exportQuery }), controller.exportCsv);
router.get("/:id", authenticate, authorize("donations:read"), validateRequest({ params: idParams }), controller.get);
router.patch("/:id/verify", authenticate, authorize("donations:verify"), requireRecentAuth(), validateRequest({ params: idParams }), controller.reverify);

export default router;
