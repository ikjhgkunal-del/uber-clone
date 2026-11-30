import { Kafka, logLevel, type Consumer, type Producer } from "kafkajs";
import type { Pool } from "pg";
type Log = { warn: (data: object, message: string) => void };
export type MessagePosition = {
  topic: string;
  partition: number;
  offset: string;
};
export function kafkaEnabled() {
  const mode = process.env.EVENT_TRANSPORT ?? "http";
  if (!["http", "kafka"].includes(mode))
    throw new Error("Invalid EVENT_TRANSPORT");
  return mode === "kafka";
}
export const rideTopic = () => process.env.RIDE_EVENTS_TOPIC ?? "ride-events";
export const paymentTopic = () =>
  process.env.PAYMENT_EVENTS_TOPIC ?? "payment-events";
export function createKafkaClient(clientId: string) {
  const brokers = (process.env.KAFKA_BROKERS ?? "kafka:19092")
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);
  if (!brokers.length) throw new Error("KAFKA_BROKERS must contain a broker");
  return new Kafka({
    clientId,
    brokers,
    logLevel: logLevel.NOTHING,
    connectionTimeout: 3000,
    requestTimeout: 10000,
    retry: { retries: 2, restartOnFailure: async () => false },
  });
}
// At-least-once publishing: a crash before marking may resend; consumers deduplicate event IDs.
export function createOutboxPublisher(clientId: string) {
  let producer: Producer | null = null,
    connected = false;
  async function close() {
    const old = producer;
    producer = null;
    connected = false;
    await old?.disconnect();
  }
  return {
    close,
    async publish(
      pool: Pool,
      select: string,
      mark: string,
      topic: string,
      envelope: (row: any) => object,
      key: (row: any) => string,
    ) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const rows = (await c.query(select)).rows;
        if (rows.length) {
          if (!producer)
            producer = createKafkaClient(clientId).producer({
              allowAutoTopicCreation: true,
              maxInFlightRequests: 1,
            });
          if (!connected) {
            await producer.connect();
            connected = true;
          }
          for (const row of rows) {
            await producer.send({
              topic,
              acks: -1,
              timeout: 10000,
              messages: [
                { key: key(row), value: JSON.stringify(envelope(row)) },
              ],
            });
            await c.query(mark, [row.id]);
          }
        }
        await c.query("COMMIT");
        return rows.length;
      } catch (error) {
        await c.query("ROLLBACK");
        await close().catch(() => {});
        throw error;
      } finally {
        c.release();
      }
    },
  };
}
export function startKafkaConsumer(
  clientId: string,
  groupId: string,
  topics: string[],
  handle: (raw: string, position: MessagePosition) => Promise<void>,
  log: Log,
) {
  let consumer: Consumer | null = null,
    stopped = false,
    timer: ReturnType<typeof setTimeout> | null = null,
    connecting: Promise<void> | null = null;
  function schedule() {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = null;
      connecting = connect();
    }, 3000);
  }
  async function connect() {
    const previous = consumer;
    consumer = null;
    await previous?.disconnect().catch(() => {});
    if (stopped) return;
    const next = createKafkaClient(clientId).consumer({
      groupId,
      allowAutoTopicCreation: true,
      maxBytesPerPartition: 1048576,
    });
    consumer = next;
    next.on(next.events.CRASH, () => {
      if (!stopped) {
        log.warn(
          { clientId },
          "Kafka consumer interrupted; retrying failed work",
        );
        schedule();
      }
    });
    try {
      await next.connect();
      if (stopped) {
        await next.disconnect();
        return;
      }
      await next.subscribe({ topics, fromBeginning: true });
      await next.run({
        autoCommitThreshold: 1,
        eachMessage: async ({ topic, partition, message }) => {
          await handle(message.value?.toString() ?? "", {
            topic,
            partition,
            offset: message.offset,
          });
        },
      });
    } catch {
      await next.disconnect().catch(() => {});
      if (!stopped) {
        log.warn({ clientId }, "Kafka consumer connection deferred");
        schedule();
      }
    }
  }
  connecting = connect();
  return async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    await connecting;
    await consumer?.disconnect();
  };
}
export function startOutboxWorker(
  deliver: () => Promise<unknown>,
  close: () => Promise<void>,
  log: Log,
) {
  let stopped = false,
    pending: Promise<unknown> | null = null;
  const tick = () => {
    if (stopped || pending) return;
    pending = deliver()
      .catch(() => log.warn({}, "Kafka outbox retained for retry"))
      .finally(() => {
        pending = null;
      });
  };
  const timer = setInterval(tick, 2000);
  tick();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await pending;
    await close();
  };
}
