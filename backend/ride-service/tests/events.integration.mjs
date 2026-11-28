import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { dropTestDatabase } from "../../../tests/integration/database.mjs";
import { Kafka, logLevel } from "kafkajs";
process.env.SERVICE_TEST_MODE = "true";
process.env.RIDE_EVENTS_ENABLED = "true";
const connection = new URL(
  process.env.DATABASE_URL.replace("@postgres:", "@127.0.0.1:"),
);
if (!["localhost", "127.0.0.1"].includes(connection.hostname))
  throw new Error("Event tests require local PostgreSQL");
const administrator = new pg.Pool({ connectionString: connection.toString() });
const dbName = "uber_ride_test_" + randomUUID().replaceAll("-", "");
await administrator.query('CREATE DATABASE "' + dbName + '"');
connection.pathname = "/" + dbName;
process.env.DATABASE_URL = connection.toString();
process.env.KAFKA_BROKERS = "127.0.0.1:9092";
const topic = "ride-events-test-" + randomUUID();
process.env.RIDE_EVENTS_TOPIC = topic;
const { pool } = await import("../dist/ride.model.js");
const { runMigrations } = await import("../../shared/dist/migrate.js");
await runMigrations(pool, "rides");
const { publishEvents, closeEventPublisher } =
  await import("../dist/matching.service.js");
const kafka = new Kafka({
  clientId: "ride-events-test",
  brokers: ["127.0.0.1:9092"],
  logLevel: logLevel.NOTHING,
  retry: { retries: 2 },
  connectionTimeout: 3000,
});
const admin = kafka.admin(),
  consumer = kafka.consumer({ groupId: "ride-events-test-" + randomUUID() });
async function fixture() {
  const quoteId = randomUUID(),
    customerId = randomUUID(),
    rideId = randomUUID();
  const location = {
      label: "Disposable event fixture",
      latitude: 1,
      longitude: 1,
    },
    fare = { total: 8000, currency: "INR" };
  await pool.query(
    "INSERT INTO rides.quotes(id,customer_id,pickup,destination,passengers,fare) VALUES($1,$2,$3,$3,1,$4)",
    [quoteId, customerId, JSON.stringify(location), JSON.stringify(fare)],
  );
  await pool.query(
    "INSERT INTO rides.rides(id,quote_id,customer_id,passenger_name,pickup,destination,passengers,fare,idempotency_key,status) VALUES($1,$2,$3,'Disposable fixture',$4,$4,1,$5,$6,'completed')",
    [
      rideId,
      quoteId,
      customerId,
      JSON.stringify(location),
      JSON.stringify(fare),
      randomUUID(),
    ],
  );
  return (
    await pool.query(
      "INSERT INTO rides.events(ride_id,type,payload) VALUES($1,'ride.completed',$2) RETURNING id",
      [
        rideId,
        JSON.stringify({
          rideId,
          customerId,
          driverId: null,
          status: "completed",
          version: 4,
          amount: 8000,
          currency: "INR",
        }),
      ],
    )
  ).rows[0].id;
}
test(
  "durable outbox publishes to Kafka and retains events during broker failure",
  { timeout: 45000 },
  async () => {
    let timer;
    try {
      await admin.connect();
      await admin.createTopics({
        topics: [{ topic, numPartitions: 1, replicationFactor: 1 }],
      });
      await consumer.connect();
      await consumer.subscribe({ topic, fromBeginning: true });
      let receive;
      const received = new Promise((resolve) => {
        receive = resolve;
      });
      const first = await fixture();
      await consumer.run({
        eachMessage: async ({ message }) => {
          const event = JSON.parse(message.value.toString());
          if (event.eventId === first) receive(event);
        },
      });
      await publishEvents();
      timer = setTimeout(() => receive(null), 15000);
      const delivered = await received;
      clearTimeout(timer);
      assert.ok(delivered, "Kafka consumer did not receive the outbox event");
      assert.equal(delivered.type, "ride.completed");
      assert.equal(delivered.amount, 8000);
      assert.equal(delivered.currency, "INR");
      assert.ok(
        (
          await pool.query(
            "SELECT published_at FROM rides.events WHERE id=$1",
            [first],
          )
        ).rows[0].published_at,
      );
      await closeEventPublisher();
      const second = await fixture();
      process.env.KAFKA_BROKERS = "127.0.0.1:1";
      await assert.rejects(publishEvents());
      assert.equal(
        (
          await pool.query(
            "SELECT published_at FROM rides.events WHERE id=$1",
            [second],
          )
        ).rows[0].published_at,
        null,
      );
    } finally {
      clearTimeout(timer);
      await closeEventPublisher().catch(() => {});
      await consumer.disconnect().catch(() => {});
      await admin.deleteTopics({ topics: [topic] }).catch(() => {});
      await admin.disconnect().catch(() => {});
      await pool.end();
      await dropTestDatabase(administrator, dbName);
      await administrator.end();
    }
  },
);
