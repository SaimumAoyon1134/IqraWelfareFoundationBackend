import type { Router } from "express";
import type { ZodTypeAny } from "zod";
import { createContentController } from "./content.controller";
import { createContentRouter, type ContentRouterOptions } from "./content.routes";
import { createContentService, type ContentConfig } from "./content.service";
import type { ContentBase } from "./content.types";

interface Wiring<TDoc extends ContentBase, TPublic> {
  config: ContentConfig<TDoc, TPublic>;
  label: string;
  routerOptions?: ContentRouterOptions;
  schemas: { create: ZodTypeAny; update: ZodTypeAny; publicQuery: ZodTypeAny; manageQuery: ZodTypeAny };
}

/** Builds service + controller + router for one module from its config. */
export function buildContentModule<TDoc extends ContentBase, TPublic>({ config, label, schemas, routerOptions }: Wiring<TDoc, TPublic>): { service: ReturnType<typeof createContentService<TDoc, TPublic>>; router: Router } {
  const service = createContentService(config);
  const controller = createContentController(service, label);
  const router = createContentRouter({ resource: config.resource, publicKey: config.publicKey, controller, schemas, ...routerOptions });
  return { service, router };
}
