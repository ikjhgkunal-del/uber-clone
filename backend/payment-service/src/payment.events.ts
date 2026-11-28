import { Kafka, logLevel, type Consumer } from "kafkajs";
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
  if (!value || typeof value !== "object") {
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
    if (status && status >= 400 && status < 500) {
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
  let consumer: Consumer | null = null,
    stopped = false,
    timer: ReturnType<typeof setTimeout> | null = null,
    connecting: Promise<void> | null = null;
  async function connect() {
    try {
      consumer = new Kafka({
        clientId: "payment-service",
        brokers: (process.env.KAFKA_BROKERS ?? "kafka:19092").split(","),
        logLevel: logLevel.NOTHING,
        connectionTimeout: 3000,
        retry: { retries: 2 },
      }).consumer({
        groupId: process.env.PAYMENT_CONSUMER_GROUP ?? "uber-clone-payments-v1",
      });
      await consumer.connect();
      if (stopped) {
        await consumer.disconnect();
        return;
      }
      await consumer.subscribe({
        topic: process.env.RIDE_EVENTS_TOPIC ?? "ride-events",
        fromBeginning: true,
      });
      consumer.on(consumer.events.CRASH, () => {
        if (!stopped) schedule();
      });
      await consumer.run({
        eachMessage: async ({ topic, partition, message }) => {
          await handleMessage(message.value?.toString() ?? "", {
            topic,
            partition,
            offset: message.offset,
          });
        },
      });
    } catch {
      if (!stopped) {
        log.warn({}, "Payment event consumer will retry connection");
        schedule();
      }
    }
  }
  function schedule() {
    if (timer || stopped) return;
    timer = setTimeout(() => {
      timer = null;
      connecting = (async () => {
        await consumer?.disconnect().catch(() => {});
        await connect();
      })();
    }, 3000);
  }
  if (process.env.PAYMENT_EVENTS_ENABLED === "true") connecting = connect();
  return async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    await connecting;
    await consumer?.disconnect();
  };
}
