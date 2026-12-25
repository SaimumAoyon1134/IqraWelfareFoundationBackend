import type { RequestHandler, Response } from "express";
import { env } from "../../config/env";
import { requireUser } from "../../middlewares/authenticate";
import { getValidated } from "../../middlewares/validateRequest";
import { AppError } from "../../utils/AppError";
import { sendSuccess } from "../../utils/response";
import * as queries from "./donation.queries";
import * as service from "./donation.service";
import type { CallbackKind } from "./donation.service";
import type { CallbackBody, CheckoutBody, ExportQuery, HistoryQuery, ListDonationsQuery, ReportQuery } from "./donation.validation";

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,64}$/;
const idOf = (res: Response) => getValidated<{ id: string }>(res, "params").id;

export const checkout: RequestHandler = async (req, res) => {
  const key = req.header("idempotency-key");
  if (key !== undefined && !IDEMPOTENCY_KEY.test(key)) throw new AppError(422, "Idempotency-Key must be 16 to 64 letters, digits, '-' or '_'");
  const data = await service.createCheckout(req.body as CheckoutBody, key, req);
  sendSuccess(res, { message: "Checkout created. Send the donor to redirectUrl.", data, status: 201 });
};

export const status: RequestHandler = async (_req, res) => {
  res.set("Cache-Control", "no-store");
  sendSuccess(res, { message: "Donation status fetched", data: await service.getPublicStatus(getValidated<{ transactionId: string }>(res, "params").transactionId) });
};

export const history: RequestHandler = async (_req, res) => {
  const { items, pagination } = await queries.publicHistory(getValidated<HistoryQuery>(res, "query"));
  res.set("Cache-Control", "public, max-age=60");
  sendSuccess(res, { message: "Donation history fetched", data: items, pagination });
};

export const stats: RequestHandler = async (_req, res) => {
  res.set("Cache-Control", "public, max-age=60");
  sendSuccess(res, { message: "Donation statistics fetched", data: await queries.publicStats() });
};

/** Where the donor's browser lands afterwards. The status in the URL is only a hint: the frontend must call GET /donations/status/:ref. */
const resultUrl = (ref: string | undefined, state: string) =>
  `${env.FRONTEND_URL[0]}/donations/result?${ref ? `ref=${encodeURIComponent(ref)}&` : ""}status=${state}`;

export const callback = (kind: CallbackKind): RequestHandler => async (req, res) => {
  const outcome = await service.processCallback(kind, req.body as CallbackBody);
  if (kind === "ipn") {
    sendSuccess(res, { message: "Received" });
    return;
  }
  res.redirect(303, resultUrl(outcome.transactionId, outcome.state));
};

export const list: RequestHandler = async (_req, res) => {
  const { items, pagination } = await queries.listDonations(getValidated<ListDonationsQuery>(res, "query"));
  sendSuccess(res, { message: "Donations fetched successfully", data: items, pagination });
};

export const get: RequestHandler = async (_req, res) => {
  const donation = await queries.getDonation(idOf(res));
  if (!donation) throw AppError.notFound("Donation not found");
  sendSuccess(res, { message: "Donation fetched successfully", data: donation });
};

export const reverify: RequestHandler = async (req, res) => {
  const donation = await service.reverifyDonation(idOf(res), requireUser(req));
  sendSuccess(res, { message: "Checked with the payment gateway", data: queries.toAdminDto(donation) });
};

export const report: RequestHandler = async (_req, res) => {
  sendSuccess(res, { message: "Report generated", data: await queries.buildReport(getValidated<ReportQuery>(res, "query")) });
};

export const exportCsv: RequestHandler = async (req, res) => {
  const csv = await queries.exportVerified(getValidated<ExportQuery>(res, "query"), requireUser(req));
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="donations-${new Date().toISOString().slice(0, 10)}.csv"`,
    "Cache-Control": "no-store",
  });
  res.send(`\uFEFF${csv}`); // BOM so spreadsheet apps read Bangla names correctly
};
