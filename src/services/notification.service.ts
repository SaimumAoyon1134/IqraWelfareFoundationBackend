import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../config/env";
import { logger } from "../utils/logger";

let transporter: Transporter | null | undefined;

function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  transporter =
    env.SMTP_HOST && env.SMTP_PORT
      ? nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          secure: env.SMTP_PORT === 465,
          ...(env.SMTP_USER && env.SMTP_PASS && { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }),
        })
      : null;
  return transporter;
}

export interface ContactNotice { name: string; email: string; phone?: string | undefined; subject: string; message: string }

/**
 * Tells the foundation a contact message arrived. Best effort: the message is already stored, so a mail failure
 * is logged and never shown to the visitor. The message text is never written to the logs.
 */
export async function notifyContactMessage(msg: ContactNotice): Promise<void> {
  const to = env.CONTACT_NOTIFY_EMAIL;
  const mailer = getTransporter();
  if (!to || !mailer) {
    logger.info("Contact notification skipped (SMTP or CONTACT_NOTIFY_EMAIL not configured)");
    return;
  }
  try {
    await mailer.sendMail({
      from: env.SMTP_FROM ?? env.SMTP_USER ?? to,
      to,
      replyTo: msg.email, // already validated as a single address
      subject: `[Website] ${msg.subject}`.slice(0, 200), // single line, validated upstream
      text: `From: ${msg.name} <${msg.email}>${msg.phone ? `\nPhone: ${msg.phone}` : ""}\n\n${msg.message}\n`,
    });
  } catch (err) {
    logger.error({ err }, "Failed to send contact notification email");
  }
}
