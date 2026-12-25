const BASE = "https://res.cloudinary.com";

/** Responsive widths offered to the browser through srcset. */
export const IMAGE_WIDTHS = [400, 800, 1200, 1600] as const;

/** f_auto picks AVIF/WebP per browser, q_auto tunes quality. Derived images also drop EXIF data such as GPS positions. */
export const imageUrl = (cloud: string, publicId: string, transform = "f_auto,q_auto"): string => `${BASE}/${cloud}/image/upload/${transform}/${publicId}`;

export const imageSrcSet = (cloud: string, publicId: string): string =>
  IMAGE_WIDTHS.map((w) => `${imageUrl(cloud, publicId, `c_limit,w_${w},f_auto,q_auto`)} ${w}w`).join(", ");

export const imageThumbnailUrl = (cloud: string, publicId: string): string => imageUrl(cloud, publicId, "c_fill,w_400,h_300,f_auto,q_auto");

/** Raw files (PDF). The publicId carries the ".pdf" extension. */
export const rawUrl = (cloud: string, publicId: string): string => `${BASE}/${cloud}/raw/upload/${publicId}`;

export const videoUrl = (cloud: string, publicId: string): string => `${BASE}/${cloud}/video/upload/q_auto/${publicId}.mp4`;
export const videoThumbnailUrl = (cloud: string, publicId: string): string => `${BASE}/${cloud}/video/upload/so_0,f_jpg,w_800,q_auto/${publicId}.jpg`;
