import type { RequestHandler } from "express";
import { getValidated } from "../../middlewares/validateRequest";
import { sendSuccess } from "../../utils/response";
import { listAuditLogs } from "./audit.service";
import type { ListAuditQuery } from "./audit.validation";

export const list: RequestHandler = async (_req, res) => {
  const { logs, pagination } = await listAuditLogs(getValidated<ListAuditQuery>(res, "query"));
  sendSuccess(res, { message: "Audit logs fetched successfully", data: logs, pagination });
};
