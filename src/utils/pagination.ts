import { z } from "zod";
import type { Pagination } from "../types/api";

/** Spread into a query schema: `z.object({ ...paginationShape, search: ... }).strict()` */
export const paginationShape = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export const skipFor = (page: number, limit: number): number => (page - 1) * limit;

export const buildPagination = (page: number, limit: number, total: number): Pagination => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});
