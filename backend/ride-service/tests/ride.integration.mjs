import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
process.env.SERVICE_TEST_MODE = "true";
process.env.AUTH_TEST_MODE = "true";
process.env.RIDE_EVENTS_ENABLED = "false";
process.env.ROUTING_PROVIDER = "demo";
process.env.DATABASE_URL = process.env.DATABASE_URL.replace(
  "@postgres:",
  "@127.0.0.1:",
);
process.env.REDIS_URL = process.env.REDIS_URL.replace(
  "://redis:",
  "://127.0.0.1:",
);
for (const name of ["DATABASE_URL", "REDIS_URL"])
  if (!["localhost", "127.0.0.1"].includes(new URL(process.env[name]).hostname))
    throw new Error("Disposable tests require local PostgreSQL and Redis");
process.env.AUTH_SERVICE_URL = "http://127.0.0.1:8080/api/auth";
process.env.USER_SERVICE_URL = "http://127.0.0.1:8080/api/users";
const { buildApp: authBuilder } =
  await import("../../auth-service/dist/index.js");
const { pool: authPool } =
  await import("../../auth-service/dist/auth.model.js");
const auth = await authBuilder();
const { pool: driverPool } =
  await import("../../driver-service/dist/driver.model.js");
const { redis, onlineKey } =
  await import("../../driver-service/dist/location.service.js");
const { runMigrations } = await import("../../shared/dist/migrate.js");
await runMigrations(driverPool, "drivers");
await redis.connect();
const { buildApp: driverBuilder } =
  await import("../../driver-service/dist/index.js");
const driverApp = await driverBuilder();
process.env.DRIVER_SERVICE_URL = await driverApp.listen({
  host: "127.0.0.1",
  port: 0,
});
const { pool } = await import("../dist/ride.model.js");
await runMigrations(pool, "rides");
await runMigrations(pool, "rides");
const { buildApp } = await import("../dist/index.js");
const app = await buildApp();
const { matchRide, releaseEnded, reconcileReservations } =
  await import("../dist/matching.service.js");
const fixtures = [];
async function identity(role = "customer", verified = true) {
  const id = randomUUID(),
    sid = randomUUID();
  await pool.query(
    "INSERT INTO auth.users(id,email,role,display_name,email_verified) VALUES($1,$2,$3,$4,$5)",
    [id, "ride-test-" + id + "@example.test", role, "Demo " + role, verified],
  );
  await pool.query(
    "INSERT INTO auth.sessions(id,user_id,refresh_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
    [sid, id, createHash("sha256").update(randomBytes(32)).digest("hex")],
  );
  fixtures.push(id);
  return { id, sid, token: auth.jwt.sign({ sub: id, sid, role }) };
}
const req = (u, url, body, method = body ? "POST" : "GET", headers = {}) =>
  app.inject({
    url,
    method,
    headers: {
      "x-requested-with": "uber-clone",
      ...(u ? { authorization: "Bearer " + u.token } : {}),
      ...headers,
    },
    ...(body ? { payload: body } : {}),
  });
const dreq = (u, url, body, method = body ? "PUT" : "GET") =>
  driverApp.inject({
    url,
    method,
    headers: {
      "x-requested-with": "uber-clone",
      authorization: "Bearer " + u.token,
    },
    ...(body ? { payload: body } : {}),
  });
const point = { latitude: -75, longitude: 1 };
const input = {
  pickup: { label: "Demo research pickup", ...point },
  destination: {
    label: "Demo research destination",
    latitude: -74.98,
    longitude: 1.04,
  },
  passengers: 1,
};
async function driver(vehicleType = "car") {
  const u = await identity("driver");
  assert.equal(
    (
      await dreq(u, "/me", {
        name: "Demo Driver",
        phone: "+919876543210",
        licenseNumber: "DEMO12345",
        licenseExpires: "2099-12-31",
        version: 1,
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (
      await dreq(
        u,
        "/me/vehicles",
        {
          make: "Toyota",
          model: "Camry",
          color: "Black",
          plate: randomBytes(6).toString("hex"),
          year: 2024,
          seats: { car: 4, sedan: 4, xl: 6, auto: 3, bike: 1 }[vehicleType],
          vehicleType,
        },
        "POST",
      )
    ).statusCode,
    201,
  );
  assert.equal(
    (
      await dreq(u, "/me/availability", {
        online: true,
        latitude: -75.01,
        longitude: 1,
      })
    ).statusCode,
    200,
  );
  return u;
}
async function booking(u, data = input) {
  const q = await req(u, "/quotes", data);
  assert.equal(q.statusCode, 201, q.body);
  const created = await req(u, "/", { quoteId: q.json().quote.id }, "POST", {
    "idempotency-key": randomUUID(),
  });
  assert.equal(created.statusCode, 201, created.body);
  return created.json().ride;
}
async function moveTo(u, ride, target) {
  for (let i = 0; i < 15; i++) {
    const result = await req(u, "/" + ride.id + "/simulate", {
      version: ride.version,
    });
    assert.equal(result.statusCode, 200, result.body);
    const p = result.json().location;
    if (
      Math.abs(p.latitude - target.latitude) < 0.0001 &&
      Math.abs(p.longitude - target.longitude) < 0.0001
    )
      return;
  }
  throw new Error("Demo movement did not reach the target");
}
test("ride quotes, idempotency, matching, reservations, lifecycle, history and failure recovery", async () => {
  try {
    const a = await identity(),
      b = await identity(),
      unverified = await identity("customer", false),
      d = await driver(),
      otherDriver = await driver();
    assert.equal((await req(null, "/active")).statusCode, 401);
    assert.equal((await req(null, "/maps/config")).statusCode, 401);
    const mapsConfig = await req(a, "/maps/config");
    assert.equal(mapsConfig.statusCode, 200);
    assert.equal(mapsConfig.headers["cache-control"], "no-store");
    assert.deepEqual(Object.keys(mapsConfig.json()).sort(), [
      "browserKey",
      "mapId",
    ]);
    assert.ok(
      mapsConfig.json().browserKey ===
        (process.env.GOOGLE_MAPS_BROWSER_KEY ?? ""),
    );
    assert.equal((await req(unverified, "/quotes", input)).statusCode, 403);
    assert.equal((await req(d, "/quotes", input)).statusCode, 403);
    assert.equal(
      (
        await req(a, "/quotes", {
          ...input,
          pickup: { ...input.pickup, latitude: null },
        })
      ).statusCode,
      400,
    );
    assert.equal(
      (await req(a, "/quotes", { ...input, total: 1 })).statusCode,
      400,
    );
    assert.equal(
      (await req(a, "/quotes", { ...input, destination: input.pickup }))
        .statusCode,
      400,
    );
    assert.equal(
      (
        await req(a, "/quotes", {
          ...input,
          destination: { label: "Too far", latitude: 50, longitude: 1 },
        })
      ).statusCode,
      400,
    );
    const quote = (await req(a, "/quotes", input)).json().quote;
    assert.ok(Number.isInteger(quote.fare.total));
    assert.equal(
      quote.fare.total,
      quote.fare.base +
        quote.fare.distance +
        quote.fare.time +
        quote.fare.minimumAdjustment +
        (quote.fare.surgeAmount ?? 0) +
        (quote.fare.bookingFee ?? 0) +
        (quote.fare.tolls ?? 0) +
        (quote.fare.surcharge ?? 0) +
        (quote.fare.tax ?? 0),
    );
    assert.equal(quote.fare.currency, "INR");
    assert.equal(quote.fare.routeSource, "demo");
    assert.equal(quote.route, null);
    const originalFetch = globalThis.fetch,
      oldRoutesKey = process.env.GOOGLE_ROUTES_API_KEY;
    try {
      process.env.ROUTING_PROVIDER = "google";
      process.env.GOOGLE_ROUTES_API_KEY = "integration-only-server-key";
      globalThis.fetch = (url, options) =>
        String(url).startsWith("https://routes.googleapis.com/")
          ? Promise.resolve(
              Response.json({
                routes: [
                  {
                    distanceMeters: 4512,
                    duration: "629s",
                    polyline: {
                      encodedPolyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
                    },
                  },
                ],
              }),
            )
          : originalFetch(url, options);
      const routed = await req(a, "/quotes", input);
      assert.equal(routed.statusCode, 201, routed.body);
      const road = routed.json().quote;
      assert.equal(road.fare.routeSource, "google");
      assert.equal(road.fare.distanceKm, 4.51);
      assert.equal(road.fare.durationMinutes, 11);
      assert.ok(road.route.encodedPolyline);
      const stored = (
        await pool.query("SELECT fare FROM rides.quotes WHERE id=$1", [road.id])
      ).rows[0].fare;
      assert.ok(!JSON.stringify(stored).includes("encodedPolyline"));
      assert.ok(!routed.body.includes("integration-only-server-key"));
      globalThis.fetch = (url, options) =>
        String(url).startsWith("https://routes.googleapis.com/")
          ? Promise.resolve(
              new Response("private provider details", { status: 403 }),
            )
          : originalFetch(url, options);
      const unavailable = await req(a, "/quotes", input);
      assert.equal(unavailable.statusCode, 503);
      assert.ok(!unavailable.body.includes("private provider details"));
    } finally {
      globalThis.fetch = originalFetch;
      process.env.ROUTING_PROVIDER = "demo";
      if (oldRoutesKey === undefined) delete process.env.GOOGLE_ROUTES_API_KEY;
      else process.env.GOOGLE_ROUTES_API_KEY = oldRoutesKey;
    }
    assert.equal(
      (
        await req(b, "/", { quoteId: quote.id }, "POST", {
          "idempotency-key": randomUUID(),
        })
      ).statusCode,
      404,
    );
    assert.equal((await req(a, "/", { quoteId: quote.id })).statusCode, 400);
    const key = randomUUID();
    const concurrent = await Promise.all(
      [1, 2].map(() =>
        req(a, "/", { quoteId: quote.id }, "POST", { "idempotency-key": key }),
      ),
    );
    assert.ok(
      concurrent.every((r) => r.statusCode === 201),
      concurrent.map((r) => r.body).join(" "),
    );
    let ride = concurrent[0].json().ride;
    assert.equal((await req(null, "/" + ride.id + "/route")).statusCode, 401);
    assert.equal((await req(b, "/" + ride.id + "/route")).statusCode, 404);
    assert.equal((await req(a, "/" + ride.id + "/route")).json().route, null);
    assert.equal(ride.id, concurrent[1].json().ride.id);
    assert.equal((await req(a, "/active")).json().ride.id, ride.id);
    assert.equal((await req(b, "/" + ride.id)).statusCode, 404);
    const another = (await req(a, "/quotes", input)).json().quote;
    assert.equal(
      (
        await req(a, "/", { quoteId: another.id }, "POST", {
          "idempotency-key": key,
        })
      ).statusCode,
      409,
    );
    assert.equal(
      (
        await req(a, "/", { quoteId: another.id }, "POST", {
          "idempotency-key": randomUUID(),
        })
      ).statusCode,
      409,
    );
    assert.equal((await req(a, "/offers")).statusCode, 403);
    await matchRide(ride.id);
    let offer = (
      await pool.query(
        "SELECT * FROM rides.offers WHERE ride_id=$1 AND status='pending'",
        [ride.id],
      )
    ).rows[0];
    assert.ok(offer);
    const offered = offer.driver_id === d.id ? d : otherDriver,
      outsider = offer.driver_id === d.id ? otherDriver : d;
    assert.equal(
      (await req(outsider, "/" + ride.id + "/accept", undefined, "POST"))
        .statusCode,
      404,
    );
    assert.equal((await req(offered, "/offers")).json().offers[0].id, ride.id);
    const accepted = await req(
      offered,
      "/" + ride.id + "/accept",
      undefined,
      "POST",
    );
    assert.equal(accepted.statusCode, 200, accepted.body);
    ride = accepted.json().ride;
    assert.equal(ride.status, "accepted");
    assert.equal(
      (await req(offered, "/" + ride.id + "/accept", undefined, "POST"))
        .statusCode,
      200,
    );
    assert.equal(
      (await dreq(offered, "/me/availability", { online: false })).statusCode,
      409,
    );
    assert.equal(
      (
        await dreq(offered, "/me", {
          name: "Changed",
          phone: "",
          licenseNumber: "",
          licenseExpires: null,
          version: 2,
        })
      ).statusCode,
      409,
    );
    assert.equal(
      (await req(a, "/" + ride.id + "/start", { version: ride.version }))
        .statusCode,
      403,
    );
    assert.equal(
      (await req(offered, "/" + ride.id + "/start", { version: ride.version }))
        .statusCode,
      409,
    );
    assert.equal(
      (await req(offered, "/" + ride.id + "/arrive", { version: ride.version }))
        .statusCode,
      409,
    );
    await moveTo(offered, ride, input.pickup);
    let step = await req(offered, "/" + ride.id + "/arrive", {
      version: ride.version,
    });
    assert.equal(step.statusCode, 200, step.body);
    ride = step.json().ride;
    assert.equal(
      (await req(offered, "/" + ride.id + "/start", { version: 1 })).statusCode,
      409,
    );
    step = await req(offered, "/" + ride.id + "/start", {
      version: ride.version,
    });
    assert.equal(step.statusCode, 200);
    ride = step.json().ride;
    assert.equal(
      (
        await req(offered, "/" + ride.id + "/complete", {
          version: ride.version,
        })
      ).statusCode,
      409,
    );
    await moveTo(offered, ride, input.destination);
    step = await req(offered, "/" + ride.id + "/complete", {
      version: ride.version,
    });
    assert.equal(step.statusCode, 200, step.body);
    ride = step.json().ride;
    assert.equal(ride.status, "completed");
    assert.equal(ride.fare.total, quote.fare.total);
    assert.equal((await req(a, "/active")).json().ride, null);
    await releaseEnded();
    assert.equal(
      (await dreq(offered, "/me/availability")).json().availability
        .activeRideId,
      null,
    );
    assert.equal(
      (
        await req(a, "/" + ride.id + "/cancel", {
          version: ride.version,
          reason: "Too late",
        })
      ).statusCode,
      409,
    );
    assert.equal((await req(a, "/history")).json().rides[0].id, ride.id);
    assert.equal((await req(offered, "/history")).json().rides[0].id, ride.id);
    const eventRows = (
      await pool.query(
        "SELECT type,payload FROM rides.events WHERE ride_id=$1 ORDER BY created_at",
        [ride.id],
      )
    ).rows;
    assert.equal(
      eventRows.filter((e) => e.type === "ride.completed").length,
      1,
    );
    assert.ok(eventRows.every((e) => !JSON.stringify(e.payload).includes("@")));
    // Searching cancellation, declined and expired offers are preserved without double assignment.
    let cancelled = await booking(a);
    await matchRide(cancelled.id);
    offer = (
      await pool.query(
        "SELECT * FROM rides.offers WHERE ride_id=$1 AND status='pending'",
        [cancelled.id],
      )
    ).rows[0];
    assert.ok(offer);
    const declines = offer.driver_id === d.id ? d : otherDriver;
    assert.equal(
      (
        await req(
          declines,
          "/offers/" + offer.id + "/decline",
          undefined,
          "POST",
        )
      ).statusCode,
      200,
    );
    await matchRide(cancelled.id);
    const second = (
      await pool.query(
        "SELECT * FROM rides.offers WHERE ride_id=$1 AND status='pending'",
        [cancelled.id],
      )
    ).rows[0];
    assert.ok(second);
    assert.notEqual(second.driver_id, declines.id);
    await pool.query(
      "UPDATE rides.offers SET expires_at=now()-interval '1 second' WHERE id=$1",
      [second.id],
    );
    assert.equal(
      (
        await req(
          second.driver_id === d.id ? d : otherDriver,
          "/" + cancelled.id + "/accept",
          undefined,
          "POST",
        )
      ).statusCode,
      404,
    );
    await matchRide(cancelled.id);
    assert.equal(
      (
        await req(b, "/" + cancelled.id + "/cancel", {
          version: cancelled.version,
          reason: "Not mine",
        })
      ).statusCode,
      404,
    );
    let cancel = await req(a, "/" + cancelled.id + "/cancel", {
      version: cancelled.version,
      reason: "Plans changed",
    });
    assert.equal(cancel.statusCode, 200);
    assert.equal(cancel.json().ride.status, "cancelled");
    // Accepted cancellation releases the driver even when the response is retried.
    const acceptedCancel = await booking(a);
    await matchRide(acceptedCancel.id);
    const cancelOffer = (
      await pool.query(
        "SELECT driver_id FROM rides.offers WHERE ride_id=$1 AND status='pending'",
        [acceptedCancel.id],
      )
    ).rows[0];
    const cancelledDriver = cancelOffer.driver_id === d.id ? d : otherDriver;
    const cancellationRide = (
      await req(
        cancelledDriver,
        "/" + acceptedCancel.id + "/accept",
        undefined,
        "POST",
      )
    ).json().ride;
    const cancellations = await Promise.all(
      [1, 2].map(() =>
        req(a, "/" + acceptedCancel.id + "/cancel", {
          version: cancellationRide.version,
          reason: "Plans changed",
        }),
      ),
    );
    assert.deepEqual(cancellations.map((r) => r.statusCode).sort(), [200, 409]);
    await releaseEnded();
    await releaseEnded();
    assert.equal(
      (await dreq(cancelledDriver, "/me/availability")).json().availability
        .activeRideId,
      null,
    );
    // A failure after reserving a driver rolls back the ride and compensates the claim.
    const capacityRide = await booking(a, { ...input, passengers: 4 });
    await matchRide(capacityRide.id);
    const capacityOffer = (
      await pool.query(
        "SELECT driver_id FROM rides.offers WHERE ride_id=$1 AND status='pending'",
        [capacityRide.id],
      )
    ).rows[0];
    const capacityDriver = capacityOffer.driver_id === d.id ? d : otherDriver;
    await pool.query("UPDATE drivers.vehicles SET seats=1 WHERE user_id=$1", [
      capacityDriver.id,
    ]);
    assert.equal(
      (
        await req(
          capacityDriver,
          "/" + capacityRide.id + "/accept",
          undefined,
          "POST",
        )
      ).statusCode,
      409,
    );
    assert.equal(
      (await dreq(capacityDriver, "/me/availability")).json().availability
        .activeRideId,
      null,
    );
    assert.equal(
      (await req(a, "/" + capacityRide.id)).json().ride.status,
      "searching",
    );
    await pool.query("UPDATE drivers.vehicles SET seats=4 WHERE user_id=$1", [
      capacityDriver.id,
    ]);
    assert.equal(
      (
        await req(a, "/" + capacityRide.id + "/cancel", {
          version: capacityRide.version,
          reason: "Capacity test complete",
        })
      ).statusCode,
      200,
    );
    // Expired quotes and searches are controlled by database deadlines, not browser timers.
    const expired = (await req(b, "/quotes", input)).json().quote;
    await pool.query(
      "UPDATE rides.quotes SET expires_at=now()-interval '1 second' WHERE id=$1",
      [expired.id],
    );
    assert.equal(
      (
        await req(b, "/", { quoteId: expired.id }, "POST", {
          "idempotency-key": randomUUID(),
        })
      ).statusCode,
      409,
    );
    const unmatched = await booking(b, {
      ...input,
      pickup: { ...input.pickup, latitude: -70 },
      destination: { ...input.destination, latitude: -69.98 },
    });
    await pool.query(
      "UPDATE rides.rides SET search_expires_at=now()-interval '1 second' WHERE id=$1",
      [unmatched.id],
    );
    await matchRide(unmatched.id);
    assert.equal(
      (await req(b, "/" + unmatched.id)).json().ride.status,
      "no_driver",
    );
    // Reservations cannot be stolen and orphaned claims recover after the grace period.
    const orphan = randomUUID();
    const internalHeaders = {
      "x-service-token": process.env.INTERNAL_SERVICE_TOKEN,
      "x-requested-with": "uber-clone",
    };
    let reservation = await driverApp.inject({
      url: "/internal/drivers/" + d.id + "/reservation",
      method: "PUT",
      headers: internalHeaders,
      payload: { rideId: orphan },
    });
    assert.equal(reservation.statusCode, 200, reservation.body);
    assert.equal(
      (
        await driverApp.inject({
          url: "/internal/drivers/" + d.id + "/reservation",
          method: "PUT",
          headers: internalHeaders,
          payload: { rideId: randomUUID() },
        })
      ).statusCode,
      409,
    );
    await pool.query(
      "UPDATE drivers.driver_profiles SET reserved_at=now()-interval '2 minutes' WHERE user_id=$1",
      [d.id],
    );
    await reconcileReservations();
    assert.equal(
      (await dreq(d, "/me/availability")).json().availability.activeRideId,
      null,
    );
    assert.equal(
      (await driverApp.inject({ url: "/internal/reservations" })).statusCode,
      401,
    );
    assert.equal(
      (await fetch("http://127.0.0.1:8080/api/drivers/internal/reservations"))
        .status,
      404,
    );
    // Cursor pagination has no overlap and rejects a cursor belonging to another account.
    for (let i = 0; i < 22; i++) {
      const qid = randomUUID();
      await pool.query(
        "INSERT INTO rides.quotes(id,customer_id,pickup,destination,passengers,fare) VALUES($1,$2,$3,$4,1,$5)",
        [
          qid,
          b.id,
          JSON.stringify(input.pickup),
          JSON.stringify(input.destination),
          JSON.stringify(quote.fare),
        ],
      );
      await pool.query(
        "INSERT INTO rides.rides(quote_id,customer_id,passenger_name,pickup,destination,passengers,fare,idempotency_key,status) VALUES($1,$2,'Pagination demo',$3,$4,1,$5,$6,'completed')",
        [
          qid,
          b.id,
          JSON.stringify(input.pickup),
          JSON.stringify(input.destination),
          JSON.stringify(quote.fare),
          randomUUID(),
        ],
      );
    }
    const page1 = (await req(b, "/history")).json();
    assert.equal(page1.rides.length, 20);
    assert.ok(page1.nextCursor);
    const page2 = (await req(b, "/history?cursor=" + page1.nextCursor)).json();
    assert.ok(page2.rides.length >= 3);
    assert.ok(
      page2.rides.every((r) => !page1.rides.some((p) => p.id === r.id)),
    );
    assert.equal(
      (await req(a, "/history?cursor=" + page1.nextCursor)).statusCode,
      400,
    );

    // Five categories use stored quote IDs and exclusively match the active vehicle category.
    for (const oldDriver of [d, otherDriver]) await redis.del(onlineKey(oldDriver.id));
    const categoryCustomer = await identity();
    const categoryDrivers = {};
    for (const type of ["car", "sedan", "xl", "auto", "bike"])
      categoryDrivers[type] = await driver(type);
    const optionsResponse = await req(
      categoryCustomer,
      "/quote-options",
      input,
    );
    assert.equal(optionsResponse.statusCode, 201, optionsResponse.body);
    const options = optionsResponse.json().quotes;
    assert.equal(options.length, 5);
    assert.equal(new Set(options.map((q) => q.fare.total)).size, 5);
    assert.equal(
      (
        await req(categoryCustomer, "/quote-options", {
          ...input,
          passengers: 6,
        })
      ).json().quotes[0].rideType,
      "xl",
    );
    assert.equal(
      (
        await req(categoryCustomer, "/quote-options", {
          ...input,
          passengers: 6,
        })
      ).json().quotes.length,
      1,
    );
    assert.equal(
      (
        await req(categoryCustomer, "/quotes", {
          ...input,
          rideType: "auto",
          passengers: 4,
        })
      ).statusCode,
      400,
    );
    for (const type of ["auto", "bike", "sedan", "xl", "car"]) {
      const q = options.find((q) => q.rideType === type);
      const booked = await req(
        categoryCustomer,
        "/",
        { quoteId: q.id },
        "POST",
        { "idempotency-key": randomUUID() },
      );
      assert.equal(booked.statusCode, 201, booked.body);
      const ride = booked.json().ride;
      assert.equal(ride.rideType, type);
      assert.equal(ride.fare.total, q.fare.total);
      await matchRide(ride.id);
      const assigned = (
        await pool.query(
          "SELECT driver_id FROM rides.offers WHERE ride_id=$1 AND status='pending'",
          [ride.id],
        )
      ).rows;
      assert.ok(assigned.length > 0);
      const categories = (
        await pool.query(
          "SELECT vehicle_type FROM drivers.vehicles WHERE user_id=ANY($1::uuid[]) AND is_active",
          [assigned.map((o) => o.driver_id)],
        )
      ).rows;
      assert.ok(categories.every((v) => v.vehicle_type === type));
      for (const other of Object.keys(categoryDrivers).filter(
        (t) => t !== type,
      ))
        assert.equal(
          (await req(categoryDrivers[other], "/offers"))
            .json()
            .offers.some((o) => o.id === ride.id),
          false,
        );
      const accepted = await req(
        categoryDrivers[type],
        "/" + ride.id + "/accept",
        {},
      );
      assert.equal(accepted.statusCode, 200, accepted.body);
      assert.equal(accepted.json().ride.driver.vehicle.vehicleType, type);
      const cancelled = await req(categoryCustomer, "/" + ride.id + "/cancel", {
        version: accepted.json().ride.version,
        reason: "Category test complete",
      });
      assert.equal(cancelled.statusCode, 200, cancelled.body);
      await releaseEnded();
    }
    // Category changes between dispatch and acceptance must fail without leaking a reservation.
    const raceRide = await booking(categoryCustomer, {
      ...input,
      rideType: "auto",
    });
    await matchRide(raceRide.id);
    await pool.query(
      "UPDATE drivers.vehicles SET vehicle_type='car' WHERE user_id=$1",
      [categoryDrivers.auto.id],
    );
    assert.equal(
      (await req(categoryDrivers.auto, "/offers")).json().offers.length,
      0,
    );
    assert.equal(
      (await req(categoryDrivers.auto, "/" + raceRide.id + "/accept", {}))
        .statusCode,
      409,
    );
    assert.equal(
      (await dreq(categoryDrivers.auto, "/me/availability")).json().availability
        .activeRideId,
      null,
    );
    await req(categoryCustomer, "/" + raceRide.id + "/cancel", {
      version: raceRide.version,
      reason: "Category race complete",
    });
    await pool.query("UPDATE auth.sessions SET revoked_at=now() WHERE id=$1", [
      a.sid,
    ]);
    assert.equal((await req(a, "/active")).statusCode, 401);
  } finally {
    await pool.query(
      "DELETE FROM rides.rides WHERE customer_id=ANY($1::uuid[])",
      [fixtures],
    );
    await pool.query(
      "DELETE FROM rides.quotes WHERE customer_id=ANY($1::uuid[])",
      [fixtures],
    );
    for (const id of fixtures) await redis.del(onlineKey(id));
    await pool.query(
      "DELETE FROM drivers.driver_profiles WHERE user_id=ANY($1::uuid[])",
      [fixtures],
    );
    await pool.query(
      "DELETE FROM users.customer_profiles WHERE user_id=ANY($1::uuid[])",
      [fixtures],
    );
    await pool.query("DELETE FROM auth.users WHERE id=ANY($1::uuid[])", [
      fixtures,
    ]);
    await app.close();
    await driverApp.close();
    await auth.close();
    await redis.quit();
    await pool.end();
    await driverPool.end();
    await authPool.end();
  }
});
