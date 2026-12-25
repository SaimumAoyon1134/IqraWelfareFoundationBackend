import type { RequestHandler } from "express";
import { MAX_FILES_PER_UPLOAD } from "../../constants/media";
import { env } from "../../config/env";
import { authenticate, requireUser } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { upload } from "../../middlewares/upload";
import { uploadLimiter } from "../../middlewares/uploadLimiter";
import { AppError } from "../../utils/AppError";
import { toLoc } from "../../utils/localized";
import { logger } from "../../utils/logger";
import { imageSrcSet, imageThumbnailUrl } from "../../utils/mediaUrls";
import { sendSuccess } from "../../utils/response";
import { buildContentModule } from "../content";
import type { Ctx } from "../content/content.service";
import { Event } from "../events/event.model";
import { refsFrom } from "../media/media.refs";
import * as media from "../media/media.service";
import { GalleryItem } from "./gallery.model";
import { createGalleryBody, galleryQueries, galleryUploadBody, updateGalleryBody, type GalleryUploadBody } from "./gallery.validation";

/**
 * POST /gallery: one request, up to 10 images, shared title/category/event.
 * All files are checked by content BEFORE anything is uploaded; if anything fails midway, everything done so far is undone.
 */
async function uploadGalleryImages(files: Express.Multer.File[], meta: GalleryUploadBody, ctx: Ctx) {
  const inspected = files.map((f) => media.inspectFile(f, "image")); // 415 / 413 before any upload happens
  const uploaded: string[] = [];
  const created: string[] = [];
  try {
    for (const file of inspected) {
      const image = await media.uploadImage(file, ctx.actor);
      uploaded.push(image.publicId);
      const item = await galleryService.create(
        {
          title: { en: meta.titleEn, ...(meta.titleBn && { bn: meta.titleBn }) },
          ...(meta.descriptionEn && { description: { en: meta.descriptionEn, ...(meta.descriptionBn && { bn: meta.descriptionBn }) } }),
          category: meta.category,
          ...(meta.event && { event: meta.event }),
          image: { url: image.url, publicId: image.publicId, width: image.width, height: image.height },
        },
        ctx,
      );
      created.push(String(item.id));
    }
    return await Promise.all(created.map((id) => galleryService.getManage(id, ctx.actor)));
  } catch (err) {
    for (const id of created) await galleryService.remove(id, ctx).catch((e) => logger.error({ err: e }, "Gallery rollback failed"));
    await media.discardUnattached(uploaded).catch((e) => logger.error({ err: e }, "Gallery upload cleanup failed"));
    throw err;
  }
}

const uploadHandler: RequestHandler = async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) throw AppError.badRequest("Attach at least one image in the 'images' field");
  const meta = galleryUploadBody.parse(req.body);
  const items = await uploadGalleryImages(files, meta, { actor: requireUser(req), req });
  sendSuccess(res, { message: `${items.length} photo(s) uploaded as drafts`, data: items, status: 201 });
};

export const { service: galleryService, router: galleryRouter } = buildContentModule({
  label: "Gallery photo",
  schemas: { create: createGalleryBody, update: updateGalleryBody, ...galleryQueries },
  routerOptions: {
    createPermission: "upload",
    customCreate: [authenticate, authorize("gallery:upload"), uploadLimiter, upload.array("images", MAX_FILES_PER_UPLOAD), uploadHandler],
  },
  config: {
    resource: "gallery",
    label: "Gallery photo",
    model: GalleryItem,
    statusField: "status",
    publicKey: "id",
    searchFields: ["title.en", "title.bn", "description.en"],
    sorts: { newest: { publishedAt: -1 }, oldest: { publishedAt: 1 }, title: { "title.en": 1 } },
    defaultSort: "newest",
    mediaRefs: refsFrom([{ path: "image", kind: "image" }]),
    queryFilter: (q) => ({ ...(q.category ? { category: q.category } : {}), ...(q.event ? { event: q.event } : {}) }),
    beforeSave: async (data) => {
      if (data.event && !(await Event.exists({ _id: data.event }))) {
        throw new AppError(422, "The selected event does not exist", [{ field: "event", message: "Unknown event" }]);
      }
    },
    // Shaped like the frontend's GalleryPhoto, plus responsive delivery (srcSet, thumbnail).
    toPublic: (d) => {
      const cloud = env.CLOUDINARY_CLOUD_NAME;
      return {
        id: String(d._id),
        src: d.image.url,
        srcSet: cloud ? imageSrcSet(cloud, d.image.publicId) : null,
        thumbnail: cloud ? imageThumbnailUrl(cloud, d.image.publicId) : d.image.url,
        width: d.image.width ?? null,
        height: d.image.height ?? null,
        alt: toLoc(d.title),
        title: toLoc(d.title),
        description: toLoc(d.description),
        category: d.category.toLowerCase(),
        event: d.event ? String(d.event) : null,
        date: d.publishedAt ?? null,
      };
    },
  },
});
