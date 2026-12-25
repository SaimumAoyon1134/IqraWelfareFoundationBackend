import { buildContentModule } from "../content";
import { refsFrom } from "../media/media.refs";
import { toLoc, toLocParagraphs } from "../../utils/localized";
import { News } from "./news.model";
import { createNewsBody, newsQueries, updateNewsBody } from "./news.validation";

export const { service: newsService, router: newsRouter } = buildContentModule({
  label: "News",
  schemas: { create: createNewsBody, update: updateNewsBody, ...newsQueries },
  config: {
    resource: "news",
    label: "News",
    model: News,
    statusField: "status",
    publicKey: "slug",
    slugFrom: (input) => input.title?.en,
    searchFields: ["title.en", "title.bn", "excerpt.en", "excerpt.bn", "tags"],
    sorts: { newest: { publishedAt: -1 }, oldest: { publishedAt: 1 }, title: { "title.en": 1 } },
    mediaRefs: refsFrom([{ path: "featuredImage", kind: "image" }]),
    defaultSort: "newest",
    queryFilter: (q) => (q.category ? { category: q.category } : {}),
    prepareCreate: (input, actor) => ({ author: input.author ?? actor.name, tags: input.tags ?? [] }),
    // Shape matches the frontend's NewsItem type: localized text always has both languages.
    toPublic: (d) => ({
      id: String(d._id),
      slug: d.slug,
      category: d.category.toLowerCase(),
      title: toLoc(d.title),
      excerpt: toLoc(d.excerpt),
      body: toLocParagraphs(d.content),
      image: d.featuredImage?.url ?? null,
      author: d.author,
      tags: d.tags,
      date: d.publishedAt ?? null,
    }),
  },
});
