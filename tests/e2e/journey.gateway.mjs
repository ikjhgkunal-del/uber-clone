import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import {
  base,
  fixtures,
  login,
  request,
  eventually,
  prepareDriver,
} from "./fixtures.mjs";

const fixture = await fixtures();
const sockets = [];
const pickup = { label: "Journey test pickup", latitude: -75, longitude: 1 };
const destination = {
  label: "Journey test destination",
  latitude: -74.99,
  longitude: 1.02,
};
async function socket(user, rideId) {
  const ws = new WebSocket(base.replace("http", "ws") + "/ws", {
    origin: base,
  });
  sockets.push(ws);
  const snapshots = [];
  ws.on("message", (raw) => {
    const m = JSON.parse(raw);
    if (m.type === "snapshot") snapshots.push(m.trip.ride);
  });
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
    setTimeout(
      () => reject(new Error("WebSocket connection timeout")),
      5000,
    ).unref();
  });
  ws.send(JSON.stringify({ type: "authenticate", token: user.token, rideId }));
  await eventually(
    () => snapshots,
    (s) => s.length > 0,
    "initial live snapshot",
  );
  return { ws, snapshots };
}
try {
  const customer = await login(await fixture.account("customer"));
  const driver = await login(await fixture.account("driver"));
  const stranger = await login(await fixture.account("customer"));
  await prepareDriver(driver, pickup);
  const { preferences } = await request(customer, "/payments/preferences");
  await request(
    customer,
    "/payments/preferences",
    { method: "demo_card", scenario: "decline", version: preferences.version },
    "PUT",
  );
  const { quote } = await request(customer, "/rides/quotes", {
    pickup,
    destination,
    passengers: 1,
  });
  const key = randomUUID();
  let { ride } = await request(
    customer,
    "/rides/",
    { quoteId: quote.id },
    "POST",
    { "idempotency-key": key },
  );
  assert.equal(
    (
      await request(customer, "/rides/", { quoteId: quote.id }, "POST", {
        "idempotency-key": key,
      })
    ).ride.id,
    ride.id,
  );
  await assert.rejects(request(stranger, "/rides/" + ride.id), /404/);
  const live = await socket(customer, ride.id);
  await eventually(
    () => request(driver, "/rides/offers"),
    (r) => r.offers.some((o) => o.id === ride.id),
    "driver offer",
  );
  ride = (await request(driver, "/rides/" + ride.id + "/accept", {})).ride;
  await eventually(
    () => live.snapshots,
    (s) => s.some((r) => r?.status === "accepted"),
    "accepted live update",
  );
  live.ws.close();
  const reconnected = await socket(customer, ride.id);
  assert.equal(reconnected.snapshots.at(-1).status, "accepted");
  for (const action of ["arrive", "start"])
    ride = (
      await request(driver, `/rides/${ride.id}/${action}`, {
        version: ride.version,
      })
    ).ride;
  await assert.rejects(
    request(customer, `/rides/${ride.id}/complete`, { version: ride.version }),
    /403/,
  );
  for (let i = 0; i < 16; i++) {
    const { location } = await request(driver, `/rides/${ride.id}/simulate`, {
      version: ride.version,
    });
    if (
      Math.abs(location.latitude - destination.latitude) < 0.0001 &&
      Math.abs(location.longitude - destination.longitude) < 0.0001
    )
      break;
  }
  ride = (
    await request(driver, `/rides/${ride.id}/complete`, {
      version: ride.version,
    })
  ).ride;
  assert.equal(ride.status, "completed");
  assert.equal(ride.fare.total, quote.fare.total);
  let { payment } = await eventually(
    () => request(customer, `/payments/rides/${ride.id}`),
    (r) => r.payment?.status === "failed",
    "declined payment",
  );
  const current = (await request(customer, "/payments/preferences"))
    .preferences;
  await request(
    customer,
    "/payments/preferences",
    { method: "demo_upi", scenario: "success", version: current.version },
    "PUT",
  );
  const retryKey = randomUUID(),
    retryBody = { version: payment.version };
  payment = (
    await request(
      customer,
      `/payments/${payment.id}/retry`,
      retryBody,
      "POST",
      { "idempotency-key": retryKey },
    )
  ).payment;
  assert.equal(payment.status, "succeeded");
  assert.equal(
    (
      await request(
        customer,
        `/payments/${payment.id}/retry`,
        retryBody,
        "POST",
        { "idempotency-key": retryKey },
      )
    ).payment.id,
    payment.id,
  );
  assert.equal(payment.amount, quote.fare.total);
  assert.ok(
    (await request(customer, `/payments/${payment.id}/receipt`)).receipt,
  );
  await assert.rejects(request(stranger, `/payments/${payment.id}`), /404/);
  const inbox = await eventually(
    () => request(customer, "/notifications/"),
    (r) =>
      r.notifications.some((n) => n.type === "payment.succeeded") &&
      r.notifications.some((n) => n.type === "ride.completed"),
    "ride and payment notifications",
  );
  const message = inbox.notifications[0];
  await assert.rejects(
    request(stranger, `/notifications/${message.id}/read`, {}),
    /404/,
  );
  await request(customer, `/notifications/${message.id}/read`, {});
  await eventually(
    () => request(driver, "/drivers/me/availability"),
    (r) => !r.availability.activeRideId,
    "driver release",
  );
  const next = (
    await request(customer, "/rides/quotes", {
      pickup,
      destination,
      passengers: 1,
    })
  ).quote;
  const cancelled = (
    await request(customer, "/rides/", { quoteId: next.id }, "POST", {
      "idempotency-key": randomUUID(),
    })
  ).ride;
  assert.equal(
    (
      await request(customer, `/rides/${cancelled.id}/cancel`, {
        version: cancelled.version,
        reason: "Plans changed",
      })
    ).ride.status,
    "cancelled",
  );
  await assert.rejects(
    request(customer, `/payments/rides/${cancelled.id}`),
    /404/,
  );
  assert.equal((await request(customer, "/rides/active")).ride, null);
  console.log(
    "PASS: gateway booking, duplicate requests, ownership, live updates/reconnect, trip completion, declined payment/retry, receipt, notifications and cancellation",
  );
} finally {
  for (const ws of sockets) ws.terminate();
  await fixture.cleanup();
}
