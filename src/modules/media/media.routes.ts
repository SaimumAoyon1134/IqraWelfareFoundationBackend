import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { upload } from "../../middlewares/upload";
import { uploadLimiter } from "../../middlewares/uploadLimiter";
import { validateRequest } from "../../middlewares/validateRequest";
import { idParams } from "../content/content.validation";
import * as controller from "./media.controller";

/**
 * /media: uploads that content then references.
 * Order matters: sign-in and permission are checked BEFORE the upload is parsed, so anonymous
 * callers cannot make the server buffer large bodies.
 */
const router = Router();
router.use(authenticate);
router.post("/images", authorize("media:upload"), uploadLimiter, upload.single("file"), controller.uploadImage);
router.post("/documents", authorize("media:upload"), uploadLimiter, upload.single("file"), controller.uploadDocument);
router.post("/video-signature", authorize("videos:upload"), uploadLimiter, controller.signVideo);
router.delete("/:id", authorize("media:upload"), validateRequest({ params: idParams }), controller.remove);

export default router;
