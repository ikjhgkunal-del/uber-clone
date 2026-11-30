import { createHash } from "node:crypto";
import {
  kafkaEnabled,
  rideTopic,
  paymentTopic,
  startKafkaConsumer,
  type MessagePosition,
} from "@uber-clone/shared/kafka";
import { ServiceError } from "@uber-clone/shared/errors";
import { ingest, pool } from "./notification.service.js";
export async function handleNotificationMessage(
  raw: string,
  position: MessagePosition,
) {
  const source =
    position.topic === rideTopic()
      ? "rides"
      : position.topic === paymentTopic()
        ? "payments"
        : null;
  if (!source) throw new Error("Unexpected notification topic");
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    await reject("invalid_json");
    return;
  }
  if (
    !event ||
    typeof event !== "object" ||
    Array.isArray(event) ||
    (event.schemaVersion != null && event.schemaVersion !== 1)
  ) {
    await reject("invalid_envelope");
    return;
  }
  try {
    await ingest(source, {
      ...event,
      referenceId:
        event.referenceId ??
        (source === "rides" ? event.rideId : event.paymentId),
    });
  } catch (error) {
    if (error instanceof ServiceError && error.statusCode === 422) {
      await reject("invalid_source_event");
      return;
    }
    throw error;
  }
  async function reject(reason: string) {
    await pool.query(
      "INSERT INTO notifications.kafka_rejections(topic,partition_number,offset_value,reason,payload_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
      [
        position.topic,
        position.partition,
        position.offset,
        reason,
        createHash("sha256").update(raw).digest("hex"),
      ],
    );
  }
}
export function startNotificationConsumer(log: {
  warn: (data: object, message: string) => void;
}) {
  if (!kafkaEnabled()) return async () => {};
  return startKafkaConsumer(
    "notification-service",
    process.env.NOTIFICATION_CONSUMER_GROUP ?? "uber-clone-notifications-v1",
    [rideTopic(), paymentTopic()],
    handleNotificationMessage,
    log,
  );
}
