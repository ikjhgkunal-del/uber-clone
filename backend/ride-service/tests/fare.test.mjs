import { test } from "node:test";
import assert from "node:assert/strict";
import {
  estimate,
  surgeBasisPoints,
  loadTariff,
} from "../dist/fare.service.js";
const input = {
  pickup: { label: "Demo start", latitude: 0, longitude: 0 },
  destination: {
    label: "Demo end",
    latitude: 0,
    longitude: 180 / Math.PI / 6371,
  },
  passengers: 1,
};
const tariff = {
  profile: "test-inr",
  base: 5000,
  perKm: 1200,
  perMinute: 200,
  minimum: 8000,
  bookingFee: 1000,
  tolls: 0,
  surcharge: 0,
  taxBps: 0,
  routeFactorBps: 10000,
  speedKmh: 24,
  trafficBps: 10000,
};
test("upfront demo model: minimum, bounded local surge, extras and integer rounding", () => {
  const regular = estimate(input, { demand: 1, supply: 1 }, tariff);
  assert.equal(regular.distanceKm, 1);
  assert.equal(regular.durationMinutes, 3);
  assert.equal(regular.minimumAdjustment, 1200);
  assert.equal(regular.total, 9000);
  assert.equal(regular.pricingVersion, "upfront-demo-v3");
  assert.deepEqual(
    [0, 1, 2, 3, 4, 20].map((demand) =>
      surgeBasisPoints({ demand, supply: 1 }),
    ),
    [10000, 10000, 12500, 15000, 20000, 20000],
  );
  assert.equal(surgeBasisPoints({ demand: 50, supply: 0 }), 10000);
  const busy = estimate(
    input,
    { demand: 4, supply: 1 },
    { ...tariff, tolls: 2000, surcharge: 500, taxBps: 1000 },
  );
  assert.equal(busy.surgeMultiplier, 2);
  assert.equal(busy.surgeAmount, 6800);
  assert.equal(busy.minimumAdjustment, 0);
  assert.equal(busy.tax, 1710);
  assert.equal(busy.total, 18810);
  assert.ok(
    Object.values(busy)
      .filter((v) => typeof v === "number" && Number.isInteger(v))
      .every(Number.isSafeInteger),
  );
  assert.equal(
    estimate(input, { demand: 1, supply: 1 }, { ...tariff, trafficBps: 20000 })
      .durationMinutes,
    5,
  );
  assert.throws(
    () => estimate({ ...input, destination: input.pickup }),
    /0.2 and 100/,
  );
  assert.throws(
    () =>
      estimate({
        ...input,
        destination: { label: "Far", latitude: 50, longitude: 50 },
      }),
    /0.2 and 100/,
  );
  assert.throws(() => surgeBasisPoints({ demand: -1, supply: 1 }), /Invalid/);
  const quoted = estimate(input, { demand: 1, supply: 1 }, tariff),
    snapshot = structuredClone(quoted);
  estimate(input, { demand: 10, supply: 1 }, tariff);
  assert.deepEqual(quoted, snapshot);
});
test("server tariff configuration rejects invalid and overflowing values", () => {
  assert.throws(
    () =>
      estimate(
        {
          ...input,
          destination: {
            label: "Long demo route",
            latitude: 0,
            longitude: (90 * 180) / Math.PI / 6371,
          },
        },
        { demand: 1, supply: 1 },
        { ...tariff, perMinute: 1000000, trafficBps: 30000, speedKmh: 5 },
      ),
    /exceeds/,
  );
  const original = process.env.SIM_FARE_BASE_PAISE;
  try {
    process.env.SIM_FARE_BASE_PAISE = "-1";
    assert.throws(loadTariff, /Invalid fare setting/);
    process.env.SIM_FARE_BASE_PAISE = "1.5";
    assert.throws(loadTariff, /Invalid fare setting/);
  } finally {
    if (original === undefined) delete process.env.SIM_FARE_BASE_PAISE;
    else process.env.SIM_FARE_BASE_PAISE = original;
  }
});

test("vehicle categories have distinct canonical fares and passenger capacities", () => {
  const types = ["bike", "auto", "car", "sedan", "xl"];
  const fares = types.map((rideType) =>
    estimate({ ...input, rideType }, { demand: 1, supply: 1 }, tariff),
  );
  for (let i = 1; i < fares.length; i++)
    assert.ok(fares[i].total > fares[i - 1].total);
  assert.deepEqual(
    fares.map((f) => f.rideType),
    types,
  );
  assert.equal(
    estimate({ ...input, rideType: "xl", passengers: 6 }).rideName,
    "UberXL",
  );
  for (const [rideType, passengers] of [
    ["bike", 2],
    ["auto", 4],
    ["car", 5],
    ["sedan", 5],
    ["xl", 7],
  ])
    assert.throws(
      () => estimate({ ...input, rideType, passengers }),
      /category|passenger/i,
    );
  assert.throws(() => estimate({ ...input, rideType: "unknown" }), /category/i);
});
