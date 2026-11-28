import nodemailer from "nodemailer";
import { pool, emailAvailable } from "./notification.service.js";
const transport = nodemailer.createTransport({
  host: process.env.NOTIFICATION_SMTP_HOST ?? "mailpit",
  port: Number(process.env.NOTIFICATION_SMTP_PORT ?? 1025),
  secure: process.env.NOTIFICATION_SMTP_SECURE === "true",
  ...(process.env.NOTIFICATION_SMTP_USER
    ? {
        auth: {
          user: process.env.NOTIFICATION_SMTP_USER,
          pass: process.env.NOTIFICATION_SMTP_PASSWORD,
        },
      }
    : {}),
  requireTLS:
    Boolean(process.env.NOTIFICATION_SMTP_USER) &&
    process.env.NOTIFICATION_SMTP_SECURE !== "true",
  connectionTimeout: 4000,
  greetingTimeout: 4000,
  socketTimeout: 5000,
});
export async function deliverEmail() {
  if (!emailAvailable()) return;
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    // Transactional advisory lock prevents concurrent workers sending the same batch.
    const locked = (
      await c.query(
        "SELECT pg_try_advisory_xact_lock(hashtext('notification-email')) AS locked",
      )
    ).rows[0].locked;
    if (!locked) {
      await c.query("ROLLBACK");
      return;
    }
    const jobs = (
      await c.query(
        `SELECT j.notification_id,n.title,n.body,p.email,p.email_enabled FROM notifications.email_jobs j JOIN notifications.messages n ON n.id=j.notification_id LEFT JOIN notifications.preferences p ON p.user_id=n.user_id WHERE j.status='pending' AND j.next_attempt_at<=now() ORDER BY j.next_attempt_at LIMIT 5 FOR UPDATE OF j`,
      )
    ).rows;
    for (const job of jobs) {
      if (!job.email_enabled || !job.email) {
        await c.query(
          "UPDATE notifications.email_jobs SET status='cancelled' WHERE notification_id=$1",
          [job.notification_id],
        );
        continue;
      }
      try {
        await transport.sendMail({
          signal: AbortSignal.timeout(10000),
          from:
            process.env.NOTIFICATION_SMTP_FROM ??
            "Uber Clone <no-reply@example.test>",
          to: job.email,
          subject: `Uber Clone · ${job.title}`,
          text: `${job.title}\n\n${job.body}\n\nOpen Notifications in Uber Clone for details. This is an independent student ride simulator. No real money is charged.`,
          messageId: `<${job.notification_id}@notifications.uber-clone.local>`,
        });
        await c.query(
          "UPDATE notifications.email_jobs SET status='sent',sent_at=now(),attempts=attempts+1 WHERE notification_id=$1",
          [job.notification_id],
        );
      } catch {
        await c.query(
          "UPDATE notifications.email_jobs SET attempts=attempts+1,status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'pending' END,next_attempt_at=now()+interval '1 minute'*power(2,attempts) WHERE notification_id=$1",
          [job.notification_id],
        );
      }
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
