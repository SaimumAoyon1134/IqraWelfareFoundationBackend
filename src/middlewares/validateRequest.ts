import type { RequestHandler, Response } from "express";
import type { ZodTypeAny } from "zod";

interface Schemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

/**
 * Validates and replaces request data with the parsed result. Use `.strict()` on body schemas so
 * unknown fields are rejected. Parsed query/params are read with getValidated() because Express 5
 * exposes req.query as a read-only getter. ZodError is turned into a 422 by errorHandler.
 */
export const validateRequest =
  (schemas: Schemas): RequestHandler =>
  (req, res, next) => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.query) res.locals.query = schemas.query.parse(req.query);
      if (schemas.params) res.locals.params = schemas.params.parse(req.params);
      next();
    } catch (err) {
      next(err);
    }
  };

export const getValidated = <T>(res: Response, key: "query" | "params"): T => res.locals[key] as T;
