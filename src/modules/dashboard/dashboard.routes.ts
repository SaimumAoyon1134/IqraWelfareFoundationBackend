import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import * as controller from "./dashboard.controller";
import { recentQuery } from "./dashboard.validation";

/**
 * /dashboard: administrators only. Every endpoint needs dashboard:read AND the permission for the data it shows,
 * so an editor cannot read donation figures and a finance admin cannot read news statistics.
 */
export const dashboardRouter = Router();
dashboardRouter.use(authenticate);
dashboardRouter.get("/overview", authorize("dashboard:read"), controller.overview);
dashboardRouter.get("/recent-news", authorize("dashboard:read", "news:read"), validateRequest({ query: recentQuery }), controller.recentNews);
dashboardRouter.get("/recent-events", authorize("dashboard:read", "events:read"), validateRequest({ query: recentQuery }), controller.recentEvents);
dashboardRouter.get("/recent-notices", authorize("dashboard:read", "notices:read"), validateRequest({ query: recentQuery }), controller.recentNotices);
dashboardRouter.get("/pending-approvals", authorize("dashboard:read"), validateRequest({ query: recentQuery }), controller.pendingApprovals);
dashboardRouter.get("/donations-summary", authorize("dashboard:read", "donations:read"), controller.donationsSummary);
dashboardRouter.get("/projects-summary", authorize("dashboard:read", "projects:read"), controller.projectsSummary);
dashboardRouter.get("/activities-summary", authorize("dashboard:read", "activities:read"), controller.activitiesSummary);

/** /impact: public counters for the home page. */
export const impactRouter = Router();
impactRouter.get("/", controller.impact);
