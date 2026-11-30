import { kafkaEnabled } from "@uber-clone/shared/kafka";
import { createHash } from "node:crypto";
import { ServiceError } from "@uber-clone/shared/errors";
import type { FastifyBaseLogger } from "fastify";
import { internalRequest } from "@uber-clone/shared/internal";
import { pool, ingest, type SourceEvent } from "./notification.service.js";
import { deliverEmail } from "./email.service.js";
export async function syncSource(source: "rides" | "payments") {
  const base =
    source === "rides"
      ? (process.env.RIDE_SERVICE_URL ?? "http://ride-service:3004")
      : (process.env.PAYMENT_SERVICE_URL ?? "http://payment-service:3005");
  const result = await internalRequest(base, "/internal/notifications");
  if (!Array.isArray(result.events) || result.events.length > 50)
    throw new Error("Invalid source feed");
  const ids: string[] = [];
  for (const event of result.events as SourceEvent[]) {
    try {
      await ingest(source, event);
    } catch (error) {
      if (
        !(error instanceof ServiceError) ||
        error.statusCode !== 422 ||
        !event?.eventId ||
        !/^[0-9a-f-]{36}$/i.test(event.eventId)
      )
        throw error;
      await pool.query(
        "INSERT INTO notifications.rejected_events(source,event_id,payload_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [
          source,
          event.eventId,
          createHash("sha256").update(JSON.stringify(event)).digest("hex"),
        ],
      );
    }
    ids.push(event.eventId);
  }
  if (ids.length)
    await internalRequest(base, "/internal/notifications/ack", "POST", { ids });
  return ids.length;
}
export function startWorker(log: FastifyBaseLogger) {
  let stopped = false,
    busy = false,
    current: Promise<void> = Promise.resolve();
  async function run() {
    if (stopped || busy) return;
    busy = true;
    try {
      for (const source of kafkaEnabled()
        ? []
        : (["rides", "payments"] as const)) {
        if (stopped) break;
        try {
          await syncSource(source);
        } catch {
          log.warn(
            { source },
            "Notification source unavailable; durable events will retry",
          );
        }
      }
      if (!stopped) await deliverEmail();
    } catch {
      log.warn("Notification delivery will retry");
    } finally {
      busy = false;
    }
  }
  const tick = () => {
    if (!stopped && !busy) current = run();
  };
  const timer = setInterval(tick, 3000);
  tick();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await current;
  };
}
