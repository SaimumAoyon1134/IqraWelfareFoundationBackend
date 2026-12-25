import { z } from "zod";
import { VIDEO_CATEGORIES } from "./video.model";
import { listQueries } from "../content/content.validation";
import { localizedText } from "../../utils/localized";
import { nonEmptyObject } from "../../utils/validators";
import { parseYouTubeId } from "../../utils/youtube";

const common = {
  title: localizedText(3, 200),
  description: localizedText(10, 1000, true).optional(),
  category: z.enum(VIDEO_CATEGORIES),
};

/**
 * Two sources only. YouTube: a link is parsed down to its video id (https, exact YouTube hosts), so pasted <iframe> HTML,
 * look-alike domains and javascript: URLs are all rejected. Cloudinary: the id issued by POST /media/video-signature.
 */
export const createVideoBody = z.discriminatedUnion("videoType", [
  z
    .object({
      videoType: z.literal("YOUTUBE"),
      url: z.string().trim().max(300).refine((v) => parseYouTubeId(v) !== null, "Only https links to YouTube videos are accepted"),
      ...common,
    })
    .strict(),
  z
    .object({ videoType: z.literal("CLOUDINARY"), publicId: z.string().regex(/^iqra\/videos\/[a-f0-9]{32}$/, "Invalid video id"), ...common })
    .strict(),
]);

// The source of a video cannot change; to swap the file, delete the video and add a new one.
export const updateVideoBody = z.object(common).partial().strict().refine(nonEmptyObject, "At least one field is required");

export const videoQueries = listQueries(["newest", "oldest", "title"], {
  category: z.enum(VIDEO_CATEGORIES).optional(),
  videoType: z.enum(["YOUTUBE", "CLOUDINARY"]).optional(),
});
