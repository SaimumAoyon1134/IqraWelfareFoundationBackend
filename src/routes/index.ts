import { Router } from "express";
import { activityRouter } from "../modules/activities/activity.module";
import auditRoutes from "../modules/audit/audit.routes";
import authRoutes from "../modules/auth/auth.routes";
import { contactAdminRouter, contactPublicRouter } from "../modules/contact/contact.routes";
import { campaignRouter } from "../modules/campaigns/campaign.module";
import donationRoutes from "../modules/donations/donation.routes";
import { dashboardRouter, impactRouter } from "../modules/dashboard/dashboard.routes";
import { eventRouter } from "../modules/events/event.module";
import { galleryRouter } from "../modules/gallery/gallery.module";
import mediaRoutes from "../modules/media/media.routes";
import { videoRouter } from "../modules/videos/video.module";
import { historyRouter } from "../modules/history/history.module";
import { newsRouter } from "../modules/news/news.module";
import { noticeRouter } from "../modules/notices/notice.module";
import { memberRouter } from "../modules/organizational-members/member.module";
import { channelAdminRouter, donationMethodsRouter } from "../modules/payment-channels/channel.routes";
import { projectRouter } from "../modules/projects/project.module";
import userRoutes from "../modules/users/user.routes";

/**
 * Versioned API router (everything except /health, which app.ts mounts separately so monitors are never rate-limited).
 */
const router = Router();

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/audit-logs", auditRoutes);

router.use("/news", newsRouter);
router.use("/events", eventRouter);
router.use("/activities", activityRouter);
router.use("/projects", projectRouter);
router.use("/notices", noticeRouter);
router.use("/organization-members", memberRouter);
router.use("/history", historyRouter);
router.use("/gallery", galleryRouter);
router.use("/videos", videoRouter);
router.use("/media", mediaRoutes);
router.use("/donation-campaigns", campaignRouter);
router.use("/donations", donationRoutes);
router.use("/dashboard", dashboardRouter);
router.use("/impact", impactRouter);

router.use("/contact", contactPublicRouter);
router.use("/contact-messages", contactAdminRouter);
router.use("/donation-methods", donationMethodsRouter);
router.use("/payment-channels", channelAdminRouter);

export default router;
