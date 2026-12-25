import type { Response } from "express";
import type { Pagination } from "../types/api";

interface SuccessOptions<T> {
  message: string;
  data?: T;
  status?: number;
  pagination?: Pagination;
}

/** Every successful response goes through here so the envelope never drifts. */
export function sendSuccess<T>(res: Response, { message, data, status = 200, pagination }: SuccessOptions<T>): void {
  res.status(status).json({ success: true, message, data: data ?? null, ...(pagination && { pagination }) });
}
