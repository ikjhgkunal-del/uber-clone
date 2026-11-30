import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { Kafka, logLevel } from "kafkajs";
import { fixtures, login, request, prepareDriver } from "./fixtures.mjs";

// This local-only test deliberately interrupts the three async services/broker, never deletes volumes.
const compose = (...args) =>
  execFileSync("docker", ["compose", ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 180000,
  });
for (const service of [
  "ride-service",
  "payment-service",
  "notification-service",
]) {
  const mode = compose(
    "exec",
    "-T",
    service,
    "node",
    "-e",
    'process.stdout.write(process.env.EVENT_TRANSPORT??"")',
  ).toString();
  assert.equal(mode, "kafka", service + " must use Kafka for this check");
}
const fixture = await fixtures();
const dbUrl = new URL(process.env.DATABASE_URL);
if (dbUrl.hostname === "postgres") dbUrl.hostname = "127.0.0.1";
assert.ok(["127.0.0.1", "localhost"].includes(dbUrl.hostname));
const db = new pg.Pool({ connectionString: dbUrl.toString() });
const kafka = new Kafka({
  clientId: "kafka-journey-test",
  brokers: ["127.0.0.1:" + (process.env.KAFKA_PORT ?? "9092")],
  logLevel: logLevel.NOTHING,
});
const producer = kafka.producer(),
  rideTopic = process.env.RIDE_EVENTS_TOPIC ?? "ride-events",
  paymentTopic = process.env.PAYMENT_EVENTS_TOPIC ?? "payment-events";
let customer, driver, active;
const wait = async (read, accept, label, timeout = 60000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await read();
    if (accept(value)) return value;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw Error("Timed out: " + label);
};
const pickup = { label: "Kafka test pickup", latitude: -76, longitude: 12 },
  destination = {
    label: "Kafka test destination",
    latitude: -75.99,
    longitude: 12.02,
  };
async function book() {
  const { quote } = await request(customer, "/rides/quotes", {
    pickup,
    destination,
    passengers: 1,
  });
  return (
    await request(customer, "/rides/", { quoteId: quote.id }, "POST", {
      "idempotency-key": randomUUID(),
    })
  ).ride;
}
try {
  customer = await login(await fixture.account("customer"));
  driver = await login(await fixture.account("driver"));
  await prepareDriver(driver, pickup);
  compose("stop", "payment-service", "notification-service");
  active = await book();
  await wait(
    () => request(driver, "/rides/offers"),
    (r) => r.offers.some((o) => o.id === active.id),
    "driver offer",
  );
  active = (await request(driver, "/rides/" + active.id + "/accept", {})).ride;
  for (const action of ["arrive", "start"])
    active = (
      await request(driver, "/rides/" + active.id + "/" + action, {
        version: active.version,
      })
    ).ride;
  for (let i = 0; i < 16; i++) {
    const { location } = await request(
      driver,
      "/rides/" + active.id + "/simulate",
      { version: active.version },
    );
    if (
      Math.abs(location.latitude - destination.latitude) < 0.0001 &&
      Math.abs(location.longitude - destination.longitude) < 0.0001
    )
      break;
  }
  active = (
    await request(driver, "/rides/" + active.id + "/complete", {
      version: active.version,
    })
  ).ride;
  const id = active.id;
  active = null;
  const completion = (
    await wait(
      () =>
        db.query(
          "SELECT * FROM rides.events WHERE ride_id=$1 AND type='ride.completed'",
          [id],
        ),
      (r) => r.rows[0]?.published_at,
      "completion published with consumer stopped",
    )
  ).rows[0];
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM payments.payments WHERE ride_id=$1",
        [id],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM notifications.messages WHERE user_id=$1",
        [customer.id],
      )
    ).rows[0].n,
    0,
  );
  console.log(
    "PASS: completed ride is retained in Kafka while payment and notification consumers are stopped",
  );
  compose(
    "up",
    "-d",
    "--no-deps",
    "--wait",
    "--wait-timeout",
    "120",
    "payment-service",
  );
  const payment = (
    await wait(
      () => db.query("SELECT * FROM payments.payments WHERE ride_id=$1", [id]),
      (r) => r.rows[0]?.status === "succeeded",
      "payment consumer catch-up",
    )
  ).rows[0];
  const attempt = (
    await wait(
      () =>
        db.query("SELECT * FROM payments.attempts WHERE payment_id=$1", [
          payment.id,
        ]),
      (r) => r.rows[0]?.published_at,
      "payment event published",
    )
  ).rows[0];
  assert.equal(payment.amount, completion.payload.amount);
  assert.equal(
    completion.payment_delivered_at,
    null,
    "HTTP payment delivery must remain disabled",
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM notifications.messages WHERE user_id=$1",
        [customer.id],
      )
    ).rows[0].n,
    0,
  );
  console.log(
    "PASS: payment consumer catches up, verifies the saved fare and publishes its result",
  );
  compose(
    "up",
    "-d",
    "--no-deps",
    "--wait",
    "--wait-timeout",
    "120",
    "notification-service",
  );
  await wait(
    () =>
      db.query("SELECT type FROM notifications.messages WHERE user_id=$1", [
        customer.id,
      ]),
    (r) =>
      r.rows.some((x) => x.type === "payment.succeeded") &&
      r.rows.some((x) => x.type === "ride.completed"),
    "notification consumer catch-up",
  );
  console.log("PASS: notification consumer catches up on both retained topics");
  await producer.connect();
  const completionEvent = {
    ...completion.payload,
    schemaVersion: 1,
    eventId: completion.id,
    type: completion.type,
    rideId: id,
    referenceId: id,
    occurredAt: completion.created_at,
  };
  const paymentEvent = {
    schemaVersion: 1,
    eventId: attempt.id,
    type: "payment.succeeded",
    referenceId: payment.id,
    rideId: id,
    customerId: customer.id,
    driverId: driver.id,
    occurredAt: attempt.created_at,
  };
  for (const [topic, event] of [
    [rideTopic, completionEvent],
    [paymentTopic, paymentEvent],
  ]) {
    await producer.send({
      topic,
      messages: [{ key: id, value: JSON.stringify(event) }],
    });
    const [poison] = await producer.send({
      topic,
      messages: [{ key: id, value: "invalid-test-json" }],
    });
    await wait(
      () =>
        db.query(
          "SELECT 1 FROM notifications.kafka_rejections WHERE topic=$1 AND partition_number=$2 AND offset_value=$3",
          [topic, poison.partition, poison.baseOffset],
        ),
      (r) => r.rowCount === 1,
      "poison notification event quarantined",
    );
    if (topic === rideTopic)
      await wait(
        () =>
          db.query(
            "SELECT 1 FROM payments.rejected_events WHERE topic=$1 AND partition_number=$2 AND offset_value=$3",
            [topic, poison.partition, poison.baseOffset],
          ),
        (r) => r.rowCount === 1,
        "poison payment event quarantined",
      );
  }
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM payments.attempts WHERE payment_id=$1",
        [payment.id],
      )
    ).rows[0].n,
    1,
  );
  const messages = await db.query(
    "SELECT type,count(*)::int AS n FROM notifications.messages WHERE user_id=$1 AND type IN ('ride.completed','payment.succeeded') GROUP BY type",
    [customer.id],
  );
  assert.ok(messages.rows.every((r) => r.n === 1));
  assert.equal(messages.rowCount, 2);
  console.log(
    "PASS: duplicate events cause no duplicate charge/message; malformed events are quarantined",
  );
  await producer.disconnect();
  compose("stop", "kafka");
  active = await book();
  active = (
    await request(customer, "/rides/" + active.id + "/cancel", {
      version: active.version,
      reason: "Kafka outage test",
    })
  ).ride;
  const cancelled = active.id;
  active = null;
  assert.equal(
    (
      await db.query(
        "SELECT published_at FROM rides.events WHERE ride_id=$1 AND type='ride.cancelled'",
        [cancelled],
      )
    ).rows[0].published_at,
    null,
  );
  compose("up", "-d", "--no-deps", "--wait", "--wait-timeout", "150", "kafka");
  await wait(
    () =>
      db.query(
        "SELECT published_at FROM rides.events WHERE ride_id=$1 AND type='ride.cancelled'",
        [cancelled],
      ),
    (r) => Boolean(r.rows[0]?.published_at),
    "outbox recovery after broker restart",
    90000,
  );
  await wait(
    () =>
      db.query(
        "SELECT 1 FROM notifications.messages WHERE user_id=$1 AND reference_id=$2 AND type='ride.cancelled'",
        [customer.id, cancelled],
      ),
    (r) => r.rowCount === 1,
    "consumer reconnect after broker restart",
    90000,
  );
  console.log(
    "PASS: broker outage retains database outbox work; publication and consumers recover after restart",
  );
} finally {
  await producer.disconnect().catch(() => {});
  compose(
    "up",
    "-d",
    "--no-deps",
    "--wait",
    "--wait-timeout",
    "150",
    "kafka",
    "payment-service",
    "notification-service",
  );
  if (
    active &&
    !["completed", "cancelled", "no_driver"].includes(active.status)
  )
    try {
      await request(customer, "/rides/" + active.id + "/cancel", {
        version: active.version,
        reason: "Kafka test cleanup",
      });
    } catch {}
  await fixture.cleanup();
  await db.end();
}
