import { describe, expect, it } from "vitest";
import { IMAGE_WIDTHS, imageSrcSet, imageThumbnailUrl, imageUrl, rawUrl, videoThumbnailUrl, videoUrl } from "../src/utils/mediaUrls";

describe("media delivery URLs", () => {
  it("serves optimised images (format and quality chosen per browser)", () => {
    expect(imageUrl("demo", "iqra/images/a")).toBe("https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/iqra/images/a");
    expect(imageThumbnailUrl("demo", "x")).toContain("c_fill,w_400,h_300");
  });

  it("builds a responsive srcset with one entry per width", () => {
    const set = imageSrcSet("demo", "iqra/images/a");
    expect(set.split(", ")).toHaveLength(IMAGE_WIDTHS.length);
    expect(set).toContain("c_limit,w_800,f_auto,q_auto/iqra/images/a 800w");
  });

  it("builds raw and video URLs", () => {
    expect(rawUrl("demo", "iqra/documents/a.pdf")).toBe("https://res.cloudinary.com/demo/raw/upload/iqra/documents/a.pdf");
    expect(videoUrl("demo", "iqra/videos/a")).toBe("https://res.cloudinary.com/demo/video/upload/q_auto/iqra/videos/a.mp4");
    expect(videoThumbnailUrl("demo", "iqra/videos/a")).toBe("https://res.cloudinary.com/demo/video/upload/so_0,f_jpg,w_800,q_auto/iqra/videos/a.jpg");
  });
});
