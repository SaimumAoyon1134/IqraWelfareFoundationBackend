import { buildContentModule } from "../content";
import { refsFrom } from "../media/media.refs";
import { toLoc } from "../../utils/localized";
import { FRONTEND_ROLE, Member } from "./member.model";
import { createMemberBody, memberQueries, updateMemberBody } from "./member.validation";

export const { service: memberService, router: memberRouter } = buildContentModule({
  label: "Member",
  schemas: { create: createMemberBody, update: updateMemberBody, ...memberQueries },
  config: {
    resource: "members",
    label: "Member",
    model: Member,
    statusField: "status",
    publicKey: "id",
    searchFields: ["name.en", "name.bn"],
    sorts: { order: { displayOrder: 1, createdAt: 1 }, newest: { createdAt: -1 }, name: { "name.en": 1 } },
    mediaRefs: refsFrom([{ path: "profileImage", kind: "image" }]),
    defaultSort: "order",
    queryFilter: (q) => (q.designation ? { designation: q.designation } : {}),
    // Email and phone are stripped from admin responses unless the caller has members:read-private.
    privateFields: ["email", "phone"],
    privatePermission: "members:read-private",
    // PUBLIC shape: contact details are deliberately absent.
    toPublic: (d) => ({
      id: String(d._id),
      role: FRONTEND_ROLE[d.designation],
      designation: d.designation,
      name: toLoc(d.name),
      bio: toLoc(d.biography),
      photo: d.profileImage?.url ?? null,
      socials: {
        ...(d.socialLinks?.facebook && { facebook: d.socialLinks.facebook }),
        ...(d.socialLinks?.linkedin && { linkedin: d.socialLinks.linkedin }),
        ...(d.socialLinks?.x && { x: d.socialLinks.x }),
        ...(d.socialLinks?.youtube && { youtube: d.socialLinks.youtube }),
        ...(d.socialLinks?.instagram && { instagram: d.socialLinks.instagram }),
      },
      displayOrder: d.displayOrder,
    }),
  },
});
