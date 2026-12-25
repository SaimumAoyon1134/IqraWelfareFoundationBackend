import { buildContentModule } from "../content";
import { toLoc } from "../../utils/localized";
import { buildVideoUrls, finalizeVideoUpload } from "../media/media.service";
import { parseYouTubeId, youtubeEmbedUrl, youtubeThumbnail, youtubeWatchUrl } from "../../utils/youtube";
import { Video } from "./video.model";
import { createVideoBody, updateVideoBody, videoQueries } from "./video.validation";

export const { service: videoService, router: videoRouter } = buildContentModule({
  label: "Video",
  schemas: { create: createVideoBody, update: updateVideoBody, ...videoQueries },
  routerOptions: { createPermission: "upload" },
  config: {
    resource: "videos",
    label: "Video",
    model: Video,
    statusField: "status",
    publicKey: "id",
    searchFields: ["title.en", "title.bn", "description.en"],
    sorts: { newest: { publishedAt: -1 }, oldest: { publishedAt: 1 }, title: { "title.en": 1 } },
    defaultSort: "newest",
    queryFilter: (q) => ({ ...(q.category ? { category: q.category } : {}), ...(q.videoType ? { videoType: q.videoType } : {}) }),
    // Cloudinary videos are claimed (and deleted from storage with the video); YouTube videos have no file of ours.
    mediaRefs: (data) => (data.cloudinaryPublicId ? [{ publicId: data.cloudinaryPublicId as string, kind: "video" as const }] : []),
    // Everything stored about the source is derived HERE, never taken from the client.
    prepareCreate: async (input, actor) => {
      if (input.videoType === "YOUTUBE") {
        const id = parseYouTubeId(input.url as string) as string;
        return { youtubeId: id, videoUrl: youtubeWatchUrl(id), thumbnail: youtubeThumbnail(id) };
      }
      const asset = await finalizeVideoUpload(input.publicId as string, actor);
      return { cloudinaryPublicId: asset.publicId, ...buildVideoUrls(asset.publicId), bytes: asset.bytes, duration: asset.duration };
    },
    // Shaped like the frontend's GalleryVideo (youtubeId, title, description, category) plus playback fields.
    toPublic: (d) => ({
      id: String(d._id),
      videoType: d.videoType.toLowerCase(),
      youtubeId: d.youtubeId ?? null,
      embedUrl: d.youtubeId ? youtubeEmbedUrl(d.youtubeId) : null,
      src: d.cloudinaryPublicId ? d.videoUrl : null,
      thumbnail: d.thumbnail,
      title: toLoc(d.title),
      description: toLoc(d.description),
      category: d.category.toLowerCase(),
      duration: d.duration ?? null,
      date: d.publishedAt ?? null,
    }),
  },
});
