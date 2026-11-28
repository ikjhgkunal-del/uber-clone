import test from "node:test";
import assert from "node:assert/strict";
import { roadRoute, routingProvider } from "../dist/routing.service.js";
import { estimate } from "../dist/fare.service.js";

const trip = {
  pickup: { label: "Start", latitude: 28.6315, longitude: 77.2167 },
  destination: { label: "End", latitude: 28.6129, longitude: 77.2295 },
  passengers: 1,
};
test("Google driving route: minimal fields, timeout, canonical fare and safe failures", async () => {
  const oldKey = process.env.GOOGLE_ROUTES_API_KEY,
    oldMode = process.env.ROUTING_PROVIDER;
  try {
    delete process.env.GOOGLE_ROUTES_API_KEY;
    process.env.ROUTING_PROVIDER = "auto";
    assert.equal(
      await roadRoute(trip, () => {
        throw new Error("Must not call Google");
      }),
      null,
    );
    process.env.ROUTING_PROVIDER = "google";
    assert.throws(routingProvider, /required/);
    process.env.GOOGLE_ROUTES_API_KEY = "test-only-server-credential";
    let calls = 0;
    const route = await roadRoute(trip, async (url, options) => {
      calls++;
      assert.equal(
        url,
        "https://routes.googleapis.com/directions/v2:computeRoutes",
      );
      assert.ok(!url.includes(process.env.GOOGLE_ROUTES_API_KEY));
      assert.equal(
        options.headers["X-Goog-Api-Key"],
        process.env.GOOGLE_ROUTES_API_KEY,
      );
      assert.equal(
        options.headers["X-Goog-FieldMask"],
        "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
      );
      assert.equal(
        JSON.parse(options.body).routingPreference,
        "TRAFFIC_UNAWARE",
      );
      assert.deepEqual(JSON.parse(options.body).origin.location.latLng, {
        latitude: trip.pickup.latitude,
        longitude: trip.pickup.longitude,
      });
      assert.ok(options.signal);
      return Response.json({
        routes: [
          {
            distanceMeters: 4512,
            duration: "629.5s",
            polyline: { encodedPolyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@" },
          },
        ],
      });
    });
    assert.equal(calls, 1);
    const fare = estimate(trip, { demand: 1, supply: 1 }, undefined, route);
    assert.equal(fare.distanceKm, 4.51);
    assert.equal(fare.durationMinutes, 11);
    assert.equal(fare.routeSource, "google");
    assert.equal(fare.distance, Math.round(4.51 * fare.rates.perKm));
    assert.equal(fare.time, 11 * fare.rates.perMinute);
    assert.ok(!JSON.stringify(fare).includes("encodedPolyline"));
    for (const status of [400, 403, 429, 500])
      await assert.rejects(
        roadRoute(
          trip,
          async () => new Response("provider-secret-body", { status }),
        ),
        (e) =>
          e.statusCode === 503 && !e.message.includes("provider-secret-body"),
      );
    await assert.rejects(
      roadRoute(trip, async () => {
        throw new Error("secret network error");
      }),
      /temporarily unavailable/,
    );
    await assert.rejects(
      roadRoute(trip, async () => Response.json({ routes: [] })),
      (e) => e.statusCode === 422,
    );
    for (const body of [
      null,
      { routes: [null] },
      {},
      { routes: [{}] },
      {
        routes: [
          {
            distanceMeters: -1,
            duration: "1s",
            polyline: { encodedPolyline: "?" },
          },
        ],
      },
      {
        routes: [
          {
            distanceMeters: 1,
            duration: "Infinitys",
            polyline: { encodedPolyline: "?" },
          },
        ],
      },
    ])
      await assert.rejects(roadRoute(trip, async () => Response.json(body)));
    await assert.rejects(
      roadRoute(trip, async () => new Response("not-json")),
      /invalid response/,
    );
    await assert.rejects(
      roadRoute({ ...trip, destination: trip.pickup }, () => {
        throw new Error("Should validate before billing");
      }),
      /0.2 and 100/,
    );
    process.env.ROUTING_PROVIDER = "demo";
    assert.equal(
      await roadRoute(trip, () => {
        throw new Error("Must not call Google");
      }),
      null,
    );
  } finally {
    if (oldKey === undefined) delete process.env.GOOGLE_ROUTES_API_KEY;
    else process.env.GOOGLE_ROUTES_API_KEY = oldKey;
    if (oldMode === undefined) delete process.env.ROUTING_PROVIDER;
    else process.env.ROUTING_PROVIDER = oldMode;
  }
});
