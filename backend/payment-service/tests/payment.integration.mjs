import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import pg from "pg";
import { dropTestDatabase } from "../../../tests/integration/database.mjs";
process.env.SERVICE_TEST_MODE = "true";
process.env.AUTH_TEST_MODE = "true";
process.env.PAYMENT_EVENTS_ENABLED = "false";
const original = new URL(
  process.env.DATABASE_URL.replace("@postgres:", "@127.0.0.1:"),
);
if (!["localhost", "127.0.0.1"].includes(original.hostname))
  throw new Error("Payment tests require local PostgreSQL");
process.env.DATABASE_URL = original.toString();
process.env.AUTH_SERVICE_URL = "http://127.0.0.1:8080/api/auth";
const { buildApp: authBuilder } =
  await import("../../auth-service/dist/index.js");
const { pool: authPool } =
  await import("../../auth-service/dist/auth.model.js");
const auth = await authBuilder();
const admin = new pg.Pool({ connectionString: original.toString() });
const database = "uber_payment_test_" + randomUUID().replaceAll("-", "");
await admin.query('CREATE DATABASE "' + database + '"');
const isolated = new URL(original);
isolated.pathname = "/" + database;
process.env.DATABASE_URL = isolated.toString();
const { pool: ridePool } =
  await import("../../ride-service/dist/ride.model.js");
const { pool } = await import("../dist/payment.model.js");
const { runMigrations } = await import("../../shared/dist/migrate.js");
await runMigrations(ridePool, "rides");
await runMigrations(pool, "payments");
await runMigrations(pool, "payments");
const { buildApp: rideBuilder } =
  await import("../../ride-service/dist/index.js");
const rideApp = await rideBuilder();
process.env.RIDE_SERVICE_URL = await rideApp.listen({
  host: "127.0.0.1",
  port: 0,
});
const rideUrl = process.env.RIDE_SERVICE_URL;
const { buildApp } = await import("../dist/index.js");
const app = await buildApp();
process.env.PAYMENT_SERVICE_URL = await app.listen({
  host: "127.0.0.1",
  port: 0,
});
const paymentUrl = process.env.PAYMENT_SERVICE_URL;
const { processCompletion } = await import("../dist/payment.service.js");
const { handleMessage, startConsumer } =
  await import("../dist/payment.events.js");
const { deliverPaymentEvents } =
  await import("../../ride-service/dist/payment.client.js");
const { estimate } = await import("../../ride-service/dist/fare.service.js");
const fixtures = [];
const trip = {
  pickup: { label: "Demo pickup", latitude: 0, longitude: 0 },
  destination: { label: "Demo destination", latitude: 0, longitude: 0.01 },
  passengers: 1,
};
const fare = estimate(trip);
async function identity(role = "customer", verified = true) {
  const id = randomUUID(),
    sid = randomUUID();
  await admin.query(
    "INSERT INTO auth.users(id,email,role,display_name,email_verified) VALUES($1,$2,$3,$4,$5)",
    [
      id,
      "payment-test-" + id + "@example.test",
      role,
      "Payment demo",
      verified,
    ],
  );
  await admin.query(
    "INSERT INTO auth.sessions(id,user_id,refresh_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
    [sid, id, createHash("sha256").update(randomBytes(32)).digest("hex")],
  );
  fixtures.push(id);
  return { id, sid, token: auth.jwt.sign({ sub: id, sid, role }) };
}
async function completion(
  customer,
  driver,
  { pending = false, status = "completed", amount = fare.total } = {},
) {
  const quote = randomUUID(),
    ride = randomUUID(),
    eventId = randomUUID(),
    stored =
      amount === fare.total
        ? fare
        : {
            currency: "INR",
            base: amount,
            distance: 0,
            time: 0,
            minimumAdjustment: 0,
            total: amount,
            distanceKm: 1,
            durationMinutes: 3,
            pricingVersion: "sim-v1",
          };
  await ridePool.query(
    "INSERT INTO rides.quotes(id,customer_id,pickup,destination,passengers,fare) VALUES($1,$2,$3,$4,1,$5)",
    [
      quote,
      customer.id,
      JSON.stringify(trip.pickup),
      JSON.stringify(trip.destination),
      JSON.stringify(stored),
    ],
  );
  await ridePool.query(
    `INSERT INTO rides.rides(id,quote_id,customer_id,driver_id,passenger_name,pickup,destination,passengers,fare,idempotency_key,status,completed_at) VALUES($1,$2,$3,$4,'Demo passenger',$5,$6,1,$7,$8,$9,now())`,
    [
      ride,
      quote,
      customer.id,
      driver.id,
      JSON.stringify(trip.pickup),
      JSON.stringify(trip.destination),
      JSON.stringify(stored),
      randomUUID(),
      status,
    ],
  );
  await ridePool.query(
    "INSERT INTO rides.events(id,ride_id,type,payload,payment_delivered_at) VALUES($1,$2,'ride.completed',$3,$4)",
    [
      eventId,
      ride,
      JSON.stringify({
        rideId: ride,
        customerId: customer.id,
        driverId: driver.id,
        status,
        amount,
        currency: "INR",
      }),
      pending ? null : new Date(),
    ],
  );
  return { eventId, rideId: ride, type: "ride.completed" };
}
const req = (user, url, body, method = body ? "POST" : "GET", headers = {}) =>
  app.inject({
    url,
    method,
    headers: {
      "x-requested-with": "uber-clone",
      ...(user ? { authorization: "Bearer " + user.token } : {}),
      ...headers,
    },
    ...(body ? { payload: body } : {}),
  });
const internal = (event) =>
  app.inject({
    url: "/internal/ride-completed",
    method: "POST",
    headers: {
      "x-service-token": process.env.INTERNAL_SERVICE_TOKEN,
      "x-requested-with": "uber-clone",
    },
    payload: event,
  });
async function waitFor(check, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Expected asynchronous payment event was not observed");
}
test(
  "simulated payments: canonical fare, duplicate delivery, decline/retry, ownership, receipts and durable HTTP delivery",
  { timeout: 45000 },
  async () => {
    let kafkaAdmin, producer, stopConsumer;
    try {
      const a = await identity(),
        b = await identity(),
        driver = await identity("driver"),
        otherDriver = await identity("driver"),
        unverified = await identity("customer", false);
      assert.equal((await req(null, "/history")).statusCode, 401);
      assert.equal((await req(driver, "/preferences")).statusCode, 403);
      let settings = (await req(a, "/preferences")).json().preferences;
      assert.equal(settings.method, "demo_card");
      assert.equal(settings.scenario, "success");
      assert.equal(
        (
          await req(
            a,
            "/preferences",
            {
              method: "real_card",
              scenario: "success",
              version: settings.version,
            },
            "PUT",
          )
        ).statusCode,
        400,
      );
      assert.equal(
        (
          await req(
            a,
            "/preferences",
            {
              method: "demo_card",
              scenario: "success",
              version: settings.version,
              cardNumber: "fake",
            },
            "PUT",
          )
        ).statusCode,
        400,
      );
      const first = await completion(a, driver);
      assert.equal(
        (
          await app.inject({
            url: "/internal/ride-completed",
            method: "POST",
            headers: { "x-requested-with": "uber-clone" },
            payload: first,
          })
        ).statusCode,
        401,
      );
      assert.equal((await internal({ ...first, amount: 1 })).statusCode, 400);
      assert.equal(
        (await internal({ ...first, eventId: randomUUID() })).statusCode,
        409,
      );
      const deliveries = await Promise.all(
        Array.from({ length: 5 }, () => internal(first)),
      );
      assert.ok(
        deliveries.every((r) => r.statusCode === 200),
        deliveries.map((r) => r.body).join(" "),
      );
      const paidId = deliveries[0].json().paymentId;
      assert.ok(deliveries.every((r) => r.json().paymentId === paidId));
      assert.equal(
        Number(
          (
            await pool.query(
              "SELECT count(*) FROM payments.attempts WHERE payment_id=$1",
              [paidId],
            )
          ).rows[0].count,
        ),
        1,
      );
      let paid = (await req(a, "/" + paidId)).json().payment;
      assert.equal(paid.status, "succeeded");
      assert.equal(paid.amount, fare.total);
      assert.equal(paid.fare.pricingVersion, "upfront-demo-v2");
      assert.equal((await req(b, "/" + paidId)).statusCode, 404);
      assert.equal((await req(otherDriver, "/" + paidId)).statusCode, 404);
      assert.equal((await req(driver, "/" + paidId)).statusCode, 200);
      assert.equal(
        (await req(driver, "/" + paidId + "/receipt")).statusCode,
        403,
      );
      assert.equal(
        (
          await req(
            driver,
            "/" + paidId + "/retry",
            { version: paid.version },
            "POST",
            { "idempotency-key": randomUUID() },
          )
        ).statusCode,
        403,
      );
      const receipt = (await req(a, "/" + paidId + "/receipt")).json().receipt;
      assert.equal(receipt.simulated, true);
      assert.match(receipt.notice, /No real money/);
      assert.equal(receipt.amount, fare.total);
      assert.match(receipt.receiptNumber, /^SIM-/);
      assert.equal(
        (await req(a, "/rides/" + first.rideId)).json().payment.id,
        paidId,
      );
      assert.equal((await req(b, "/rides/" + first.rideId)).statusCode, 404);
      // A successful record never initiates another charge, even with a fresh retry key.
      assert.equal(
        (
          await req(a, "/" + paidId + "/retry", { version: 1 }, "POST", {
            "idempotency-key": randomUUID(),
          })
        ).statusCode,
        200,
      );
      assert.equal(
        Number(
          (
            await pool.query(
              "SELECT count(*) FROM payments.attempts WHERE payment_id=$1",
              [paidId],
            )
          ).rows[0].count,
        ),
        1,
      );
      settings = (
        await req(
          a,
          "/preferences",
          {
            method: "demo_upi",
            scenario: "decline",
            version: settings.version,
          },
          "PUT",
        )
      ).json().preferences;
      assert.equal(
        (
          await req(
            a,
            "/preferences",
            { method: "demo_card", scenario: "success", version: 1 },
            "PUT",
          )
        ).statusCode,
        409,
      );
      const declined = await completion(a, driver);
      const declineResult = await internal(declined);
      const failedId = declineResult.json().paymentId;
      let failed = (await req(a, "/" + failedId)).json().payment;
      assert.equal(failed.status, "failed");
      assert.equal(failed.method, "demo_upi");
      assert.equal(failed.failureCode, "DEMO_DECLINED");
      assert.equal((await req(a, "/" + failedId + "/receipt")).statusCode, 409);
      await internal(declined);
      assert.equal(
        Number(
          (
            await pool.query(
              "SELECT count(*) FROM payments.attempts WHERE payment_id=$1",
              [failedId],
            )
          ).rows[0].count,
        ),
        1,
      );
      assert.equal(
        (await req(a, "/" + failedId + "/retry", { version: failed.version }))
          .statusCode,
        400,
      );
      assert.equal(
        (
          await req(a, "/" + failedId + "/retry", { version: 1 }, "POST", {
            "idempotency-key": randomUUID(),
          })
        ).statusCode,
        409,
      );
      settings = (
        await req(
          a,
          "/preferences",
          {
            method: "demo_card",
            scenario: "success",
            version: settings.version,
          },
          "PUT",
        )
      ).json().preferences;
      const key = randomUUID();
      const retries = await Promise.all(
        [1, 2, 3].map(() =>
          req(
            a,
            "/" + failedId + "/retry",
            { version: failed.version },
            "POST",
            { "idempotency-key": key },
          ),
        ),
      );
      assert.ok(retries.every((r) => r.statusCode === 200));
      assert.ok(retries.every((r) => r.json().payment.status === "succeeded"));
      assert.equal(
        Number(
          (
            await pool.query(
              "SELECT count(*) FROM payments.attempts WHERE payment_id=$1",
              [failedId],
            )
          ).rows[0].count,
        ),
        2,
      );
      assert.equal(
        (await req(a, "/" + failedId + "/receipt")).json().receipt.method,
        "demo_card",
      );
      const missing = randomUUID();
      assert.equal((await req(a, "/rides/" + missing)).statusCode, 404);
      const notCompleted = await completion(a, driver, { status: "cancelled" });
      assert.equal((await internal(notCompleted)).statusCode, 404);
      // The server uses the frozen old fare, not current tariff settings or Kafka's claimed amount.
      const old = await completion(a, driver, { amount: 7312 });
      const oldResult = await processCompletion(old);
      assert.equal(oldResult.amount, 7312);
      assert.equal(
        (await req(a, "/" + oldResult.id + "/receipt")).json().receipt.amount,
        7312,
      );
      const unverifiedEvent = await completion(unverified, driver);
      await pool.query(
        "INSERT INTO payments.preferences(user_id,scenario) VALUES($1,'decline')",
        [unverified.id],
      );
      const unverifiedPayment = await processCompletion(unverifiedEvent);
      assert.equal(
        (
          await req(
            unverified,
            "/" + unverifiedPayment.id + "/retry",
            { version: unverifiedPayment.version },
            "POST",
            { "idempotency-key": randomUUID() },
          )
        ).statusCode,
        403,
      );
      // Durable delivery retries after an outage. Both transports can safely replay the same event.
      const queued = await completion(b, driver, { pending: true });
      process.env.PAYMENT_SERVICE_URL = "http://127.0.0.1:1";
      await deliverPaymentEvents();
      assert.equal(
        (
          await ridePool.query(
            "SELECT payment_delivered_at FROM rides.events WHERE id=$1",
            [queued.eventId],
          )
        ).rows[0].payment_delivered_at,
        null,
      );
      process.env.PAYMENT_SERVICE_URL = paymentUrl;
      await deliverPaymentEvents();
      assert.ok(
        (
          await ridePool.query(
            "SELECT payment_delivered_at FROM rides.events WHERE id=$1",
            [queued.eventId],
          )
        ).rows[0].payment_delivered_at,
      );
      const queuedPayment = (await req(b, "/rides/" + queued.rideId)).json()
        .payment;
      assert.equal(queuedPayment.status, "succeeded");
      const transient = await completion(b, driver);
      process.env.RIDE_SERVICE_URL = "http://127.0.0.1:1";
      assert.equal((await internal(transient)).statusCode, 503);
      assert.equal(
        (
          await pool.query("SELECT 1 FROM payments.inbox WHERE event_id=$1", [
            transient.eventId,
          ])
        ).rowCount,
        0,
      );
      assert.equal((await internal(queued)).statusCode, 200);
      process.env.RIDE_SERVICE_URL = rideUrl;
      assert.equal((await internal(transient)).statusCode, 200);
      await handleMessage("null", { topic: "test", partition: 0, offset: "1" });
      await handleMessage("{bad", { topic: "test", partition: 0, offset: "2" });
      await handleMessage(
        JSON.stringify({ ...first, eventId: "-".repeat(36) }),
        { topic: "test", partition: 0, offset: "3" },
      );
      assert.equal(
        Number(
          (
            await pool.query(
              "SELECT count(*) FROM payments.rejected_events WHERE topic='test'",
            )
          ).rows[0].count,
        ),
        3,
      );
      await handleMessage(JSON.stringify({ ...first, amount: 1 }), {
        topic: "test",
        partition: 0,
        offset: "4",
      });
      assert.equal(
        Number(
          (
            await pool.query(
              "SELECT count(*) FROM payments.attempts WHERE payment_id=$1",
              [paidId],
            )
          ).rows[0].count,
        ),
        1,
      );
      for (let i = 0; i < 22; i++)
        await processCompletion(await completion(b, driver));
      const page1 = (await req(b, "/history")).json();
      assert.equal(page1.payments.length, 20);
      assert.ok(page1.nextCursor);
      const page2 = (
        await req(b, "/history?cursor=" + page1.nextCursor)
      ).json();
      assert.ok(page2.payments.length >= 4);
      assert.ok(
        page2.payments.every((p) => !page1.payments.some((x) => x.id === p.id)),
      );
      assert.equal(
        (await req(a, "/history?cursor=" + page1.nextCursor)).statusCode,
        400,
      );
      if (process.env.PAYMENT_TEST_KAFKA === "true") {
        const { Kafka, logLevel } = await import("kafkajs");
        const topic = "payment-test-" + randomUUID();
        process.env.RIDE_EVENTS_TOPIC = topic;
        process.env.KAFKA_BROKERS = "127.0.0.1:9092";
        process.env.PAYMENT_CONSUMER_GROUP = "payment-test-" + randomUUID();
        process.env.PAYMENT_EVENTS_ENABLED = "true";
        const kafka = new Kafka({
          clientId: "payment-test",
          brokers: ["127.0.0.1:9092"],
          logLevel: logLevel.NOTHING,
        });
        kafkaAdmin = kafka.admin();
        await kafkaAdmin.connect();
        await kafkaAdmin.createTopics({
          topics: [{ topic, numPartitions: 1, replicationFactor: 1 }],
        });
        producer = kafka.producer();
        await producer.connect();
        stopConsumer = startConsumer({ warn() {} });
        const throughKafka = await completion(a, driver);
        await producer.send({
          topic,
          messages: [
            {
              key: throughKafka.rideId,
              value: JSON.stringify({ ...throughKafka, amount: 1 }),
            },
            { key: throughKafka.rideId, value: JSON.stringify(throughKafka) },
            { key: "bad", value: "null" },
          ],
        });
        await waitFor(async () =>
          Boolean(
            (
              await pool.query(
                "SELECT 1 FROM payments.inbox WHERE event_id=$1",
                [throughKafka.eventId],
              )
            ).rowCount,
          ),
        );
        const record = (await req(a, "/rides/" + throughKafka.rideId)).json()
          .payment;
        assert.equal(record.amount, fare.total);
        assert.equal(
          Number(
            (
              await pool.query(
                "SELECT count(*) FROM payments.attempts WHERE payment_id=$1",
                [record.id],
              )
            ).rows[0].count,
          ),
          1,
        );
        await waitFor(async () =>
          Boolean(
            (
              await pool.query(
                "SELECT 1 FROM payments.rejected_events WHERE topic=$1",
                [topic],
              )
            ).rowCount,
          ),
        );
      }
      await admin.query(
        "UPDATE auth.sessions SET revoked_at=now() WHERE id=$1",
        [a.sid],
      );
      assert.equal((await req(a, "/history")).statusCode, 401);
      assert.equal(
        (await fetch("http://127.0.0.1:8080/api/payments/ready")).status,
        200,
        "Deployed payment entrypoint must start and be ready",
      );
      assert.equal(
        (await fetch("http://127.0.0.1:8080/api/payments/history")).status,
        401,
      );
      assert.equal(
        (
          await fetch(
            "http://127.0.0.1:8080/api/payments/internal/ride-completed",
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(first),
            },
          )
        ).status,
        404,
      );
    } finally {
      if (stopConsumer) await stopConsumer();
      await producer?.disconnect();
      if (kafkaAdmin) {
        await kafkaAdmin.deleteTopics({
          topics: [process.env.RIDE_EVENTS_TOPIC],
        });
        await kafkaAdmin.disconnect();
      }
      await app.close();
      await rideApp.close();
      await auth.close();
      await pool.end();
      await ridePool.end();
      await authPool.end();
      await admin.query("DELETE FROM auth.users WHERE id=ANY($1::uuid[])", [
        fixtures,
      ]);
      await dropTestDatabase(admin, database);
      await admin.end();
    }
  },
);
