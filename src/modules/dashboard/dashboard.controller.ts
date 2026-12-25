import type { RequestHandler, Response } from "express";
import { requireUser } from "../../middlewares/authenticate";
import { getValidated } from "../../middlewares/validateRequest";
import { sendSuccess } from "../../utils/response";
import * as service from "./dashboard.service";
import type { RecentQuery } from "./dashboard.validation";

/** Dashboards hold private figures: never cached by browsers or proxies. */
const respond = (res: Response, message: string, data: unknown) => {
  res.set("Cache-Control", "no-store");
  sendSuccess(res, { message, data });
};
const limitOf = (res: Response) => getValidated<RecentQuery>(res, "query").limit;

export const overview: RequestHandler = async (req, res) => respond(res, "Dashboard overview fetched successfully", await service.getOverview(requireUser(req)));
export const recentNews: RequestHandler = async (_req, res) => respond(res, "Recent news fetched successfully", await service.recentNews(limitOf(res)));
export const recentEvents: RequestHandler = async (_req, res) => respond(res, "Recent events fetched successfully", await service.recentEvents(limitOf(res)));
export const recentNotices: RequestHandler = async (_req, res) => respond(res, "Recent notices fetched successfully", await service.recentNotices(limitOf(res)));
export const pendingApprovals: RequestHandler = async (req, res) => respond(res, "Pending approvals fetched successfully", await service.pendingApprovals(requireUser(req), limitOf(res)));
export const donationsSummary: RequestHandler = async (_req, res) => respond(res, "Donations summary fetched successfully", await service.donationsSummary());
export const projectsSummary: RequestHandler = async (_req, res) => respond(res, "Projects summary fetched successfully", await service.projectsSummary());
export const activitiesSummary: RequestHandler = async (_req, res) => respond(res, "Activities summary fetched successfully", await service.activitiesSummary());

/** Public home-page counters. */
export const impact: RequestHandler = async (_req, res) => {
  res.set("Cache-Control", "public, max-age=300");
  sendSuccess(res, { message: "Impact figures fetched successfully", data: await service.publicImpact() });
};
