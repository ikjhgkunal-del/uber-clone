import {
  kafkaEnabled,
  rideTopic,
  startKafkaConsumer,
} from "@uber-clone/shared/kafka";
import { createHash } from "node:crypto";
import { pool } from "./payment.model.js";
import { processCompletion } from "./payment.service.js";
export async function handleMessage(
  raw: string,
  metadata: { topic: string; partition: number; offset: string },
) {
  let value: any;
  try {
    value = JSON.parse(raw);
  } catch {
    await reject("invalid_json");
    return;
  }
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (value.schemaVersion != null && value.schemaVersion !== 1)
  ) {
    await reject("invalid_event");
    return;
  }
  if (value.type !== "ride.completed") return;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value.eventId ?? "",
    ) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value.rideId ?? "",
    )
  ) {
    await reject("invalid_completion_event");
    return;
  }
  try {
    await processCompletion({
      eventId: value.eventId,
      rideId: value.rideId,
      type: "ride.completed",
    });
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500 && status !== 429) {
      await reject("completion_rejected_" + status);
      return;
    }
    throw e;
  }
  async function reject(reason: string) {
    await pool.query(
      "INSERT INTO payments.rejected_events(topic,partition_number,offset_value,reason,payload_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
      [
        metadata.topic,
        metadata.partition,
        metadata.offset,
        reason,
        createHash("sha256").update(raw).digest("hex"),
      ],
    );
  }
}
export function startConsumer(log: {
  warn: (data: object, message: string) => void;
}) {
  if (!kafkaEnabled())
    return async () => {};
  return startKafkaConsumer(
    "payment-service",
    process.env.PAYMENT_CONSUMER_GROUP ?? "uber-clone-payments-v1",
    [rideTopic()],
    handleMessage,
    log,
  );
}
