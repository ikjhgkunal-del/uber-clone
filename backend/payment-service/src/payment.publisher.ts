import {
  createOutboxPublisher,
  kafkaEnabled,
  paymentTopic,
  startOutboxWorker,
} from "@uber-clone/shared/kafka";
import { pool } from "./payment.model.js";
const publisher = createOutboxPublisher("payment-outbox");
export const closePaymentPublisher = () => publisher.close();
export async function publishPaymentEvents() {
  if (!kafkaEnabled()) return;
  return publisher.publish(
    pool,
    "SELECT a.id,a.created_at,a.outcome,p.id AS payment_id,p.ride_id,p.customer_id,p.driver_id FROM payments.attempts a JOIN payments.payments p ON p.id=a.payment_id WHERE a.published_at IS NULL ORDER BY a.created_at,a.id LIMIT 50 FOR UPDATE OF a SKIP LOCKED",
    "UPDATE payments.attempts SET published_at=now() WHERE id=$1",
    paymentTopic(),
    (row) => ({
      schemaVersion: 1,
      eventId: row.id,
      type: "payment." + row.outcome,
      referenceId: row.payment_id,
      paymentId: row.payment_id,
      rideId: row.ride_id,
      customerId: row.customer_id,
      driverId: row.driver_id,
      occurredAt: row.created_at,
    }),
    (row) => row.ride_id,
  );
}
export function startPaymentPublisher(log: {
  warn: (data: object, message: string) => void;
}) {
  if (!kafkaEnabled()) return async () => {};
  return startOutboxWorker(publishPaymentEvents, closePaymentPublisher, log);
}
