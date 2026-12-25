import type { RequestHandler } from "express";
import { requireUser } from "../../middlewares/authenticate";
import { getValidated } from "../../middlewares/validateRequest";
import { AppError } from "../../utils/AppError";
import { sendSuccess } from "../../utils/response";
import * as media from "./media.service";

export const uploadImage: RequestHandler = async (req, res) => {
  if (!req.file) throw AppError.badRequest("Attach an image in the 'file' field");
  const file = media.inspectFile(req.file, "image");
  sendSuccess(res, { message: "Image uploaded. Use it in content within 24 hours.", data: await media.uploadImage(file, requireUser(req)), status: 201 });
};

export const uploadDocument: RequestHandler = async (req, res) => {
  if (!req.file) throw AppError.badRequest("Attach a PDF in the 'file' field");
  const file = media.inspectFile(req.file, "document");
  sendSuccess(res, { message: "Document uploaded. Use it in content within 24 hours.", data: await media.uploadDocument(file, requireUser(req)), status: 201 });
};

export const signVideo: RequestHandler = async (req, res) => {
  sendSuccess(res, { message: "Upload the video directly to Cloudinary with these fields, then save it with POST /videos", data: await media.signVideoUpload(requireUser(req)) });
};

export const remove: RequestHandler = async (req, res) => {
  await media.deleteUnattachedUpload(getValidated<{ id: string }>(res, "params").id, requireUser(req));
  sendSuccess(res, { message: "Upload deleted" });
};
