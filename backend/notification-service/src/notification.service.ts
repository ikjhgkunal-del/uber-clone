import { createDatabasePool } from "@uber-clone/shared/database";
import { ServiceError } from "@uber-clone/shared/errors";
import type { Principal } from "@uber-clone/shared/http";
export const pool = createDatabasePool();
export const emailAvailable = () =>
  process.env.NOTIFICATION_EMAIL_ENABLED === "true";
export interface SourceEvent {
  eventId: string;
  type: string;
  referenceId: string;
  customerId: string;
  driverId: string | null;
  occurredAt: string;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const titles: Record<string, [string, string]> = {
  "ride.requested": ["Ride requested", "We’re looking for a nearby driver."],
  "ride.accepted": [
    "Your ride is confirmed",
    "The driver has accepted this simulated trip.",
  ],
  "ride.arrived": [
    "Driver at pickup",
    "Your simulated driver has reached the pickup.",
  ],
  "ride.in_progress": ["Trip started", "Your simulated trip is on its way."],
  "ride.completed": [
    "You’ve arrived",
    "Your simulated trip is complete. View your trip and payment details.",
  ],
  "ride.cancelled": [
    "Ride cancelled",
    "This trip was cancelled. No cancellation fee was charged.",
  ],
  "ride.no_driver": [
    "No driver available",
    "No driver accepted in time. You can try booking again.",
  ],
  "payment.succeeded": [
    "Payment successful",
    "The fare was collected in the simulator. No real money was charged.",
  ],
  "payment.failed": [
    "Payment needs attention",
    "The simulated payment was declined. Review payment settings and retry.",
  ],
};
export async function ingest(source: "rides" | "payments", event: SourceEvent) {
  if (
    !event ||
    !uuid.test(event.eventId) ||
    !uuid.test(event.referenceId) ||
    !uuid.test(event.customerId) ||
    (event.driverId != null && !uuid.test(event.driverId)) ||
    !Number.isFinite(Date.parse(event.occurredAt)) ||
    !titles[event.type] ||
    !event.type.startsWith(source === "rides" ? "ride." : "payment.")
  )
    throw new ServiceError("Invalid notification source event", 422);
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const recipients: [string, "customer" | "driver"][] = [
      [event.customerId, "customer"],
    ];
    if (event.driverId) recipients.push([event.driverId, "driver"]);
    for (const [userId, role] of recipients) {
      let [title, body] = titles[event.type]!;
      if (role === "driver") {
        if (event.type === "ride.arrived") {
          title = "At pickup";
          body =
            "You’ve reached the simulated pickup. Start the trip when ready.";
        }
        if (event.type === "ride.accepted") {
          title = "Trip accepted";
          body = "Head toward the simulated pickup when ready.";
        }
        if (event.type === "ride.completed") {
          title = "Trip completed";
          body =
            "The simulated trip is complete. Passenger payment status is available in Trip payments.";
        }
        if (event.type.startsWith("payment.")) {
          title =
            event.type === "payment.succeeded"
              ? "Passenger payment collected"
              : "Passenger payment pending";
          body =
            "View the passenger’s simulated collection status. This is not a driver payout.";
        }
      }
      const inserted = await c.query(
        `INSERT INTO notifications.messages(source,event_id,user_id,role,type,title,body,reference_id,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(source,event_id,user_id) DO NOTHING RETURNING id`,
        [
          source,
          event.eventId,
          userId,
          role,
          event.type,
          title,
          body,
          event.referenceId,
          event.occurredAt,
        ],
      );
      if (inserted.rowCount && emailAvailable())
        await c.query(
          `INSERT INTO notifications.email_jobs(notification_id) SELECT $1 FROM notifications.preferences WHERE user_id=$2 AND email_enabled AND email IS NOT NULL AND updated_at<=$3`,
          [inserted.rows[0].id, userId, event.occurredAt],
        );
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
const columns = `id,type,title,body,reference_id AS "referenceId",occurred_at AS "occurredAt",created_at AS "createdAt",read_at AS "readAt"`;
export async function inbox(user: Principal, cursor?: string, unread = false) {
  let anchor;
  if (cursor) {
    anchor = (
      await pool.query(
        "SELECT id,created_at::text AS created_at FROM notifications.messages WHERE id=$1 AND user_id=$2 AND role=$3",
        [cursor, user.id, user.role],
      )
    ).rows[0];
    if (!anchor) throw new ServiceError("Notification cursor not found.", 404);
  }
  const rows = (
    await pool.query(
      `SELECT ${columns} FROM notifications.messages WHERE user_id=$1 AND role=$2 ${unread ? "AND read_at IS NULL" : ""} ${anchor ? "AND (created_at,id)<($3,$4)" : ""} ORDER BY created_at DESC,id DESC LIMIT 21`,
      [user.id, user.role, ...(anchor ? [anchor.created_at, anchor.id] : [])],
    )
  ).rows;
  const count = (
    await pool.query(
      "SELECT count(*)::int AS count FROM notifications.messages WHERE user_id=$1 AND role=$2 AND read_at IS NULL",
      [user.id, user.role],
    )
  ).rows[0].count;
  return {
    notifications: rows.slice(0, 20),
    nextCursor: rows.length > 20 ? rows[19].id : null,
    unreadCount: count,
  };
}
export async function markRead(user: Principal, id: string) {
  const r = await pool.query(
    "UPDATE notifications.messages SET read_at=coalesce(read_at,now()) WHERE id=$1 AND user_id=$2 AND role=$3 RETURNING id",
    [id, user.id, user.role],
  );
  if (!r.rowCount) throw new ServiceError("Notification not found.", 404);
  return { read: true };
}
export async function preferences(user: Principal) {
  const r = (
    await pool.query(
      'SELECT email_enabled AS "emailEnabled" FROM notifications.preferences WHERE user_id=$1',
      [user.id],
    )
  ).rows[0];
  return {
    emailEnabled: r?.emailEnabled ?? false,
    emailAvailable: emailAvailable(),
  };
}
export async function setPreferences(user: Principal, enabled: boolean) {
  if (enabled && (!emailAvailable() || !user.emailVerified))
    throw new ServiceError(
      emailAvailable()
        ? "Verify your email before enabling notifications."
        : "Email notifications are disabled in this environment.",
      409,
    );
  await pool.query(
    "INSERT INTO notifications.preferences(user_id,email_enabled,email) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET email_enabled=$2,email=$3,updated_at=now()",
    [user.id, enabled, enabled ? user.email : null],
  );
  if (!enabled)
    await pool.query(
      `UPDATE notifications.email_jobs SET status='cancelled' WHERE status='pending' AND notification_id IN (SELECT id FROM notifications.messages WHERE user_id=$1)`,
      [user.id],
    );
  return preferences(user);
}
