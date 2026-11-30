import { kafkaEnabled } from "@uber-clone/shared/kafka";
import { internalRequest } from "@uber-clone/shared/internal";
import { pool } from "./ride.model.js";
export async function deliverPaymentEvents() {
  if (kafkaEnabled() || process.env.PAYMENT_DELIVERY_ENABLED === "false")
    return;
  const pending = (
    await pool.query(
      "SELECT id,ride_id FROM rides.events WHERE type='ride.completed' AND payment_delivered_at IS NULL ORDER BY created_at,id LIMIT 20",
    )
  ).rows;
  let delivered = 0;
  for (const event of pending) {
    try {
      await internalRequest(
        process.env.PAYMENT_SERVICE_URL ?? "http://payment-service:3005",
        "/internal/ride-completed",
        "POST",
        { eventId: event.id, rideId: event.ride_id, type: "ride.completed" },
      );
      await pool.query(
        "UPDATE rides.events SET payment_delivered_at=now() WHERE id=$1",
        [event.id],
      );
      delivered++;
    } catch (e) {
      if ((e as { statusCode?: number }).statusCode === 503) break;
    }
  }
  return { delivered, deferred: pending.length - delivered };
}
export function startPaymentDelivery(log: {
  warn: (data: object, message: string) => void;
}) {
  let stopped = false,
    pending: Promise<unknown> | null = null;
  function launch() {
    if (stopped || pending) return;
    pending = deliverPaymentEvents()
      .catch(() => log.warn({}, "Payment delivery deferred"))
      .finally(() => {
        pending = null;
      });
  }
  const timer = setInterval(launch, 5000);
  launch();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await pending;
  };
}
