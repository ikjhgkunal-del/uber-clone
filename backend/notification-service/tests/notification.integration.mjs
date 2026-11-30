process.env.EVENT_TRANSPORT = "http";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import net from "node:net";
import pg from "pg";
import { dropTestDatabase } from "../../../tests/integration/database.mjs";
process.env.SERVICE_TEST_MODE = "true";
process.env.NOTIFICATION_EMAIL_ENABLED = "false";
const original = new URL(
  process.env.DATABASE_URL.replace("@postgres:", "@127.0.0.1:"),
);
if (!["127.0.0.1", "localhost"].includes(original.hostname))
  throw new Error("Notification tests require local PostgreSQL");
const database = "uber_notification_test_" + randomUUID().replaceAll("-", "");
const admin = new pg.Pool({ connectionString: original.toString() });
const customer = randomUUID(),
  driver = randomUUID(),
  stranger = randomUUID();
let revoked = false;
const auth = http.createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (revoked || ![customer, driver, stranger].includes(token)) {
    res.writeHead(401);
    res.end("{}");
    return;
  }
  res.end(
    JSON.stringify({
      user: {
        id: token,
        role: token === driver ? "driver" : "customer",
        email: token + "@example.test",
        name: "Demo notification user",
        emailVerified: token !== stranger,
      },
    }),
  );
});
let delivered = 0,
  smtpFailure = false;
const smtp = net.createServer((socket) => {
  socket.write("220 localhost test SMTP\r\n");
  let buffer = "",
    dataMode = false;
  socket.on("data", (chunk) => {
    buffer += chunk;
    while (buffer.includes("\r\n")) {
      const end = buffer.indexOf("\r\n"),
        line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (dataMode) {
        if (line === ".") {
          dataMode = false;
          delivered++;
          socket.write("250 accepted\r\n");
        }
        continue;
      }
      if (/^EHLO|^HELO/.test(line)) socket.write("250 localhost\r\n");
      else if (/^MAIL FROM/i.test(line)) socket.write("250 ok\r\n");
      else if (/^RCPT TO/i.test(line))
        socket.write(smtpFailure ? "550 rejected\r\n" : "250 ok\r\n");
      else if (line === "DATA") {
        dataMode = true;
        socket.write("354 send data\r\n");
      } else if (line === "QUIT") {
        socket.end("221 bye\r\n");
      } else socket.write("250 ok\r\n");
    }
  });
  socket.on("error", () => {});
});
const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", r));
await listen(auth);
await listen(smtp);
process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${auth.address().port}`;
process.env.NOTIFICATION_SMTP_HOST = "127.0.0.1";
process.env.NOTIFICATION_SMTP_PORT = String(smtp.address().port);
await admin.query('CREATE DATABASE "' + database + '"');
const isolated = new URL(original);
isolated.pathname = "/" + database;
process.env.DATABASE_URL = isolated.toString();
const { pool, ingest } = await import("../dist/notification.service.js");
const { pool: ridePool } =
  await import("../../ride-service/dist/ride.model.js");
const { pool: paymentPool } =
  await import("../../payment-service/dist/payment.model.js");
const { runMigrations } = await import("../../shared/dist/migrate.js");
await runMigrations(pool, "notifications");
await runMigrations(pool, "notifications");
await runMigrations(ridePool, "rides");
await runMigrations(paymentPool, "payments");
const { buildApp } = await import("../dist/index.js");
const app = await buildApp();
const { buildApp: buildRide } =
  await import("../../ride-service/dist/index.js");
const rideApp = await buildRide();
process.env.RIDE_SERVICE_URL = await rideApp.listen({
  host: "127.0.0.1",
  port: 0,
});
const { buildApp: buildPayment } =
  await import("../../payment-service/dist/index.js");
const paymentApp = await buildPayment();
process.env.PAYMENT_SERVICE_URL = await paymentApp.listen({
  host: "127.0.0.1",
  port: 0,
});
const { handleNotificationMessage } =
  await import("../dist/notification.events.js");
const { syncSource } = await import("../dist/notification.handler.js");
const { deliverEmail } = await import("../dist/email.service.js");
const request = (
  user,
  url,
  body,
  method = body ? "POST" : "GET",
  headers = {},
) =>
  app.inject({
    url,
    method,
    headers: {
      authorization: "Bearer " + user,
      "x-requested-with": "uber-clone",
      origin: "http://localhost:8080",
      ...headers,
    },
    ...(body ? { payload: body } : {}),
  });
const event = (type = "ride.completed") => ({
  eventId: randomUUID(),
  type,
  referenceId: randomUUID(),
  customerId: customer,
  driverId: driver,
  occurredAt: new Date().toISOString(),
});
await test(
  "durable inbox, privacy, source replay, pagination and SMTP opt-in/retries",
  { timeout: 60000 },
  async () => {
    try {
      assert.equal((await app.inject({ url: "/" })).statusCode, 401);
      assert.equal((await request(customer, "/ready")).statusCode, 200);
      const e = event();
      await Promise.all([ingest("rides", e), ingest("rides", e)]);
      const position = {
        topic: process.env.RIDE_EVENTS_TOPIC ?? "ride-events",
        partition: 0,
        offset: "101",
      };
      await handleNotificationMessage(
        JSON.stringify({ ...e, schemaVersion: 1 }),
        position,
      );
      for (const [offset, raw] of [
        ["102", "{bad"],
        ["103", JSON.stringify({ ...e, schemaVersion: 2 })],
        ["104", JSON.stringify({ ...e, customerId: "invalid" })],
      ]) {
        await handleNotificationMessage(raw, { ...position, offset });
      }
      assert.equal(
        (
          await pool.query(
            "SELECT count(*)::int AS n FROM notifications.kafka_rejections",
          )
        ).rows[0].n,
        3,
      );

      assert.equal((await request(customer, "/")).json().unreadCount, 1);
      let inbox = (await request(customer, "/")).json();
      const id = inbox.notifications[0].id;
      assert.equal(
        (await request(stranger, "/" + id + "/read", {})).statusCode,
        404,
      );
      assert.equal((await request(stranger, "/?cursor=" + id)).statusCode, 404);
      assert.equal(
        (await request(driver, "/")).json().notifications[0].title,
        "Trip completed",
      );
      assert.equal(
        (await request(customer, "/" + id + "/read", {})).statusCode,
        200,
      );
      assert.equal(
        (await request(customer, "/" + id + "/read", {})).statusCode,
        200,
      );
      assert.equal(
        (await request(customer, "/?unread=true")).json().notifications.length,
        0,
      );
      assert.equal(
        (await request(customer, "/preferences", { emailEnabled: true }, "PUT"))
          .statusCode,
        409,
      );
      for (let i = 0; i < 23; i++)
        await ingest("rides", event("ride.accepted"));
      inbox = (await request(customer, "/")).json();
      assert.equal(inbox.notifications.length, 20);
      assert.ok(inbox.nextCursor);
      const next = (
        await request(customer, "/?cursor=" + inbox.nextCursor)
      ).json();
      assert.equal(next.notifications.length, 4);
      assert.equal(
        new Set(
          [...inbox.notifications, ...next.notifications].map((n) => n.id),
        ).size,
        24,
      );
      const before = new Date().toISOString();
      await request(customer, "/read-all", { before });
      assert.equal((await request(customer, "/")).json().unreadCount, 0);
      await ingest("rides", event("ride.arrived"));
      assert.equal((await request(customer, "/")).json().unreadCount, 1);
      assert.equal(
        (await request(customer, "/read-all", { before: "bad" })).statusCode,
        400,
      );
      assert.equal(
        (
          await request(customer, "/read-all", { before }, "POST", {
            "x-requested-with": "wrong",
          })
        ).statusCode,
        403,
      );
      revoked = true;
      assert.equal((await request(customer, "/")).statusCode, 401);
      revoked = false;
      // Exercise actual Ride outbox and authenticated HTTP acknowledgements.
      const quote = randomUUID(),
        ride = randomUUID(),
        ev = randomUUID(),
        point = { label: "Demo point", latitude: 0, longitude: 0 };
      await ridePool.query(
        "INSERT INTO rides.quotes(id,customer_id,pickup,destination,passengers,fare) VALUES($1,$2,$3,$3,1,$4)",
        [quote, customer, point, { total: 9000, currency: "INR" }],
      );
      await ridePool.query(
        "INSERT INTO rides.rides(id,quote_id,customer_id,driver_id,passenger_name,pickup,destination,passengers,fare,idempotency_key,status,completed_at) VALUES($1,$2,$3,$4,'Demo',$5,$5,1,$6,$7,'completed',now())",
        [
          ride,
          quote,
          customer,
          driver,
          point,
          { total: 9000, currency: "INR" },
          randomUUID(),
        ],
      );
      await ridePool.query(
        "INSERT INTO rides.events(id,ride_id,type,payload) VALUES($1,$2,'ride.completed',$3)",
        [ev, ride, { customerId: customer, driverId: driver }],
      );
      assert.equal(
        (await rideApp.inject({ url: "/internal/notifications" })).statusCode,
        401,
      );
      assert.equal(await syncSource("rides"), 1);
      assert.equal(await syncSource("rides"), 0);
      await ridePool.query(
        "UPDATE rides.events SET notification_delivered_at=NULL WHERE id=$1",
        [ev],
      );
      const count = (await request(customer, "/")).json().unreadCount;
      await syncSource("rides");
      assert.equal((await request(customer, "/")).json().unreadCount, count);
      const poison = randomUUID();
      await ridePool.query(
        "INSERT INTO rides.events(id,ride_id,type,payload) VALUES($1,$2,'unsupported.type','{}')",
        [poison, ride],
      );
      await syncSource("rides");
      assert.equal(
        (
          await pool.query(
            "SELECT count(*)::int AS n FROM notifications.rejected_events",
          )
        ).rows[0].n,
        1,
      );
      const replayEvent = randomUUID();
      await ridePool.query(
        "INSERT INTO rides.events(id,ride_id,type,payload) VALUES($1,$2,'ride.completed',$3)",
        [replayEvent, ride, { customerId: customer, driverId: driver }],
      );
      const canonicalSource = process.env.RIDE_SERVICE_URL;
      const ackFailure = http.createServer(async (req, res) => {
        if (req.method === "POST") {
          req.resume();
          res.writeHead(503);
          res.end("{}");
          return;
        }
        const response = await fetch(canonicalSource + req.url, {
          headers: { "x-service-token": process.env.INTERNAL_SERVICE_TOKEN },
        });
        res.writeHead(response.status, { "content-type": "application/json" });
        res.end(await response.text());
      });
      await listen(ackFailure);
      process.env.RIDE_SERVICE_URL =
        "http://127.0.0.1:" + ackFailure.address().port;
      try {
        await assert.rejects(() => syncSource("rides"));
        const afterFailure = (await request(customer, "/")).json().unreadCount;
        await assert.rejects(() => syncSource("rides"));
        assert.equal(
          (await request(customer, "/")).json().unreadCount,
          afterFailure,
        );
        assert.equal(
          (
            await ridePool.query(
              "SELECT notification_delivered_at FROM rides.events WHERE id=$1",
              [replayEvent],
            )
          ).rows[0].notification_delivered_at,
          null,
        );
      } finally {
        process.env.RIDE_SERVICE_URL = canonicalSource;
        ackFailure.closeAllConnections();
        await new Promise((r) => ackFailure.close(r));
      }
      assert.equal(await syncSource("rides"), 1);
      const pay = randomUUID();
      await paymentPool.query(
        "INSERT INTO payments.payments(id,ride_id,customer_id,driver_id,amount,currency,fare,pickup_label,destination_label,completed_at,receipt_number,status) VALUES($1,$2,$3,$4,9000,'INR',$5,'Demo pickup','Demo destination',now(),$6,'failed')",
        [pay, ride, customer, driver, { total: 9000 }, "SIM-" + pay],
      );
      await paymentPool.query(
        "INSERT INTO payments.attempts(payment_id,idempotency_key,attempt_number,method,scenario,outcome) VALUES($1,$2,1,'demo_card','decline','failed')",
        [pay, randomUUID()],
      );
      assert.equal(await syncSource("payments"), 1);
      assert.equal(await syncSource("payments"), 0);
      assert.ok(
        (await request(customer, "/"))
          .json()
          .notifications.some((n) => n.type === "payment.failed"),
      );
      const saved = process.env.RIDE_SERVICE_URL;
      process.env.RIDE_SERVICE_URL = "http://127.0.0.1:1";
      await assert.rejects(() => syncSource("rides"));
      process.env.RIDE_SERVICE_URL = saved;
      assert.equal(delivered, 0);
      process.env.NOTIFICATION_EMAIL_ENABLED = "true";
      assert.equal(
        (await request(stranger, "/preferences", { emailEnabled: true }, "PUT"))
          .statusCode,
        409,
      );
      assert.equal(
        (await request(customer, "/preferences", { emailEnabled: true }, "PUT"))
          .statusCode,
        200,
      );
      // Deliberately old events never produce backfill email.
      const old = event();
      old.occurredAt = "2020-01-01T00:00:00.000Z";
      await ingest("rides", old);
      assert.equal(
        (
          await pool.query(
            "SELECT count(*)::int AS n FROM notifications.email_jobs",
          )
        ).rows[0].n,
        0,
      );
      const mail = event();
      mail.occurredAt = new Date(Date.now() + 1000).toISOString();
      await ingest("rides", mail);
      await ingest("rides", mail);
      await deliverEmail();
      assert.equal(delivered, 1);
      await deliverEmail();
      assert.equal(delivered, 1);
      smtpFailure = true;
      const failure = event();
      failure.occurredAt = new Date(Date.now() + 1000).toISOString();
      await ingest("rides", failure);
      await deliverEmail();
      const job = (
        await pool.query(
          "SELECT attempts,status FROM notifications.email_jobs WHERE status='pending'",
        )
      ).rows[0];
      assert.equal(job.attempts, 1);
      assert.equal(job.status, "pending");
      smtpFailure = false;
      await pool.query(
        "UPDATE notifications.email_jobs SET next_attempt_at=now() WHERE status='pending'",
      );
      await deliverEmail();
      assert.equal(delivered, 2);
      smtpFailure = true;
      const terminal = event();
      terminal.occurredAt = new Date(Date.now() + 1000).toISOString();
      await ingest("rides", terminal);
      for (let i = 0; i < 5; i++) {
        await pool.query(
          "UPDATE notifications.email_jobs SET next_attempt_at=now() WHERE status='pending'",
        );
        await deliverEmail();
      }
      assert.equal(
        (
          await pool.query(
            "SELECT attempts FROM notifications.email_jobs WHERE status='failed'",
          )
        ).rows[0].attempts,
        5,
      );
      smtpFailure = false;
      const cancelled = event();
      cancelled.occurredAt = new Date(Date.now() + 1000).toISOString();
      await ingest("rides", cancelled);
      await request(customer, "/preferences", { emailEnabled: false }, "PUT");
      await deliverEmail();
      assert.equal(delivered, 2);
      assert.equal(
        (
          await pool.query(
            "SELECT count(*)::int AS n FROM notifications.email_jobs WHERE status='cancelled'",
          )
        ).rows[0].n,
        1,
      );
    } finally {
      await app.close();
      await rideApp.close();
      await paymentApp.close();
      await Promise.all([pool.end(), ridePool.end(), paymentPool.end()]);
      auth.closeAllConnections();
      await new Promise((r) => auth.close(r));
      await new Promise((r) => smtp.close(r));
      await dropTestDatabase(admin, database);
      await admin.end();
    }
  },
);
