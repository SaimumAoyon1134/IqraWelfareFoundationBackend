import { describe, expect, it } from "vitest";
import { parseYouTubeId, youtubeEmbedUrl, youtubeThumbnail, youtubeWatchUrl } from "../src/utils/youtube";

const ID = "dQw4w9WgXcQ";

describe("parseYouTubeId", () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=10s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `  https://www.youtube.com/watch?v=${ID}  `,
  ])("accepts %s", (url) => expect(parseYouTubeId(url)).toBe(ID));

  it.each([
    ["plain http", `http://www.youtube.com/watch?v=${ID}`],
    ["look-alike host", `https://youtube.com.evil.example/watch?v=${ID}`],
    ["other site", `https://evil.example/watch?v=${ID}`],
    ["userinfo trick", `https://www.youtube.com@evil.example/watch?v=${ID}`],
    ["id too short", "https://www.youtube.com/watch?v=short"],
    ["id with quote", `https://www.youtube.com/watch?v=${ID}" onload="x`],
    ["playlist only", "https://www.youtube.com/playlist?list=PL1234567890A"],
    ["javascript url", "javascript:alert(1)"],
    ["data url", "data:text/html,<script>alert(1)</script>"],
    ["pasted iframe", `<iframe src="https://www.youtube.com/embed/${ID}"></iframe>`],
    ["empty", ""],
  ])("rejects %s", (_name, url) => expect(parseYouTubeId(url)).toBeNull());

  it("builds canonical links from the id only", () => {
    expect(youtubeWatchUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`);
    expect(youtubeEmbedUrl(ID)).toBe(`https://www.youtube-nocookie.com/embed/${ID}`);
    expect(youtubeThumbnail(ID)).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`);
  });
});
