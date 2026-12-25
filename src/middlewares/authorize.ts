import type { RequestHandler } from "express";
import type { Permission } from "../constants/permissions";
import { recordAudit } from "../modules/audit/audit.service";
import { AppError } from "../utils/AppError";

/** Requires ALL listed permissions. Checked on the server for every request. */
export const authorize =
  (...required: Permission[]): RequestHandler =>
  async (req, _res, next) => {
    const user = req.user;
    if (!user) return next(AppError.unauthorized());
    if (required.every((p) => user.permissions.includes(p))) return next();

    await recordAudit({
      action: "PERMISSION_DENIED",
      actor: user,
      metadata: { required: required.join(","), method: req.method, path: `${req.baseUrl}${req.path}` },
      req,
    });
    next(AppError.forbidden());
  };
