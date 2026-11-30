import { Kafka, logLevel, type Producer } from "kafkajs";
import { pool, rideColumns } from "./ride.model.js";
import { transaction, event } from "./ride.service.js";
import * as drivers from "./driver.client.js";
let producer: Producer | null = null,
  connected = false;
export async function matchRide(id: string) {
  const ready = await transaction(async (c) => {
    const ride = (
      await c.query(
        `SELECT ${rideColumns} FROM rides.rides WHERE id=$1 AND status='searching' FOR UPDATE SKIP LOCKED`,
        [id],
      )
    ).rows[0];
    if (!ride) return null;
    await c.query(
      "UPDATE rides.offers SET status='expired' WHERE ride_id=$1 AND status='pending' AND expires_at<=now()",
      [id],
    );
    if (new Date(ride.searchExpiresAt).getTime() <= Date.now()) {
      const updated = (
        await c.query(
          `UPDATE rides.rides SET status='no_driver',version=version+1,updated_at=now() WHERE id=$1 RETURNING ${rideColumns}`,
          [id],
        )
      ).rows[0];
      await c.query(
        "UPDATE rides.offers SET status='withdrawn' WHERE ride_id=$1 AND status='pending'",
        [id],
      );
      await event(c, updated, "ride.no_driver");
      return null;
    }
    if (
      (
        await c.query(
          "SELECT 1 FROM rides.offers WHERE ride_id=$1 AND status='pending'",
          [id],
        )
      ).rowCount
    )
      return null;
    return ride;
  });
  if (!ready) return;
  const { candidates } = await drivers.candidates(
    ready.pickup,
    ready.passengers,
    ready.rideType,
  );
  await transaction(async (c) => {
    const ride = (
      await c.query(
        "SELECT id FROM rides.rides WHERE id=$1 AND status='searching' AND search_expires_at>now() FOR UPDATE SKIP LOCKED",
        [id],
      )
    ).rows[0];
    if (!ride) return;
    if (
      (
        await c.query(
          "SELECT 1 FROM rides.offers WHERE ride_id=$1 AND status='pending'",
          [id],
        )
      ).rowCount
    )
      return;
    for (const driver of candidates) {
      const excluded = (
        await c.query(
          "SELECT 1 FROM rides.offers WHERE (ride_id=$1 AND driver_id=$2) OR (driver_id=$2 AND status='pending') UNION ALL SELECT 1 FROM rides.rides WHERE driver_id=$2 AND status IN ('accepted','arrived','in_progress')",
          [id, driver.id],
        )
      ).rowCount;
      if (excluded) continue;
      await c.query(
        "INSERT INTO rides.offers(ride_id,driver_id) VALUES($1,$2)",
        [id, driver.id],
      );
      break;
    }
  });
}
export async function releaseEnded() {
  const rows = (
    await pool.query(
      "SELECT id,driver_id FROM rides.rides WHERE release_pending=true ORDER BY updated_at LIMIT 50",
    )
  ).rows;
  for (const row of rows) {
    try {
      await drivers.releaseDriver(row.driver_id, row.id);
      await pool.query(
        "UPDATE rides.rides SET release_pending=false WHERE id=$1 AND driver_id=$2",
        [row.id, row.driver_id],
      );
    } catch {
      /* Retry idempotent release on the next worker tick. */
    }
  }
}
export async function reconcileReservations() {
  const { reservations } = await drivers.reservations();
  for (const entry of reservations) {
    if (Date.now() - new Date(entry.reservedAt).getTime() < 60000) continue;
    const exists = (
      await pool.query(
        "SELECT 1 FROM rides.rides WHERE id=$1 AND driver_id=$2 AND status IN ('accepted','arrived','in_progress')",
        [entry.rideId, entry.driverId],
      )
    ).rowCount;
    if (!exists) await drivers.releaseDriver(entry.driverId, entry.rideId);
  }
}
export async function publishEvents() {
  if (process.env.RIDE_EVENTS_ENABLED !== "true") return;
  if (!producer)
    producer = new Kafka({
      clientId: "ride-service",
      brokers: (process.env.KAFKA_BROKERS ?? "kafka:19092").split(","),
      logLevel: logLevel.NOTHING,
      connectionTimeout: 3000,
      retry: { retries: 0 },
    }).producer({ allowAutoTopicCreation: true });
  if (!connected) {
    await producer.connect();
    connected = true;
  }
  const events = (
    await pool.query(
      "SELECT * FROM rides.events WHERE published_at IS NULL ORDER BY created_at,id LIMIT 50",
    )
  ).rows;
  for (const row of events) {
    await producer.send({
      topic: process.env.RIDE_EVENTS_TOPIC ?? "ride-events",
      messages: [
        {
          key: row.ride_id,
          value: JSON.stringify({
            eventId: row.id,
            type: row.type,
            occurredAt: row.created_at,
            ...row.payload,
          }),
        },
      ],
    });
    await pool.query("UPDATE rides.events SET published_at=now() WHERE id=$1", [
      row.id,
    ]);
  }
}
export async function closeEventPublisher() {
  if (producer) {
    await producer.disconnect();
    producer = null;
    connected = false;
  }
}
export function startWorker(log: {
  warn: (data: object, message: string) => void;
}) {
  let running = false,
    stopped = false,
    lastReconcile = 0;
  let pending: Promise<void> | null = null;
  async function tick() {
    if (running || stopped) return;
    running = true;
    try {
      await releaseEnded();
      const ids = (
        await pool.query(
          "SELECT id FROM rides.rides WHERE status='searching' ORDER BY created_at LIMIT 20",
        )
      ).rows;
      for (const row of ids) {
        try {
          await matchRide(row.id);
        } catch {
          log.warn({}, "Matching attempt deferred");
        }
      }
      if (Date.now() - lastReconcile > 30000) {
        try {
          await reconcileReservations();
          lastReconcile = Date.now();
        } catch {
          log.warn({}, "Reservation reconciliation deferred");
        }
      }
      try {
        await publishEvents();
      } catch {
        connected = false;
        log.warn({}, "Ride events remain in the outbox for retry");
      }
    } catch {
      log.warn({}, "Ride worker pass deferred");
    } finally {
      running = false;
    }
  }
  const launch = () => {
    if (!running && !stopped) pending = tick();
  };
  const timer = setInterval(launch, 2000);
  launch();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await pending;
    await closeEventPublisher();
  };
}
