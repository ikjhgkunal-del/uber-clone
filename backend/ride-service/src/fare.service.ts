import { distanceKm } from "@uber-clone/shared/geo";
import { ServiceError } from "@uber-clone/shared/errors";
import type { QuoteInput } from "./ride.model.js";
import { validateTrip, type RoadRoute } from "./routing.service.js";
import { rideProduct } from "@uber-clone/shared/ride-products";
export interface Market {
  demand: number;
  supply: number;
}
export function loadTariff() {
  const integer = (key: string, fallback: number, min = 0, max = 1000000) => {
    const n = Number(process.env[key] ?? fallback);
    if (!Number.isSafeInteger(n) || n < min || n > max)
      throw new Error("Invalid fare setting: " + key);
    return n;
  };
  return {
    profile: "demo-inr-v2",
    base: integer("SIM_FARE_BASE_PAISE", 5000),
    perKm: integer("SIM_FARE_PER_KM_PAISE", 1200),
    perMinute: integer("SIM_FARE_PER_MINUTE_PAISE", 200),
    minimum: integer("SIM_FARE_MINIMUM_PAISE", 8000, 1),
    bookingFee: integer("SIM_FARE_BOOKING_FEE_PAISE", 1000),
    tolls: integer("SIM_FARE_TOLLS_PAISE", 0),
    surcharge: integer("SIM_FARE_SURCHARGE_PAISE", 0),
    taxBps: integer("SIM_FARE_TAX_BPS", 0, 0, 3000),
    routeFactorBps: integer("SIM_FARE_ROUTE_FACTOR_BPS", 13000, 10000, 30000),
    speedKmh: integer("SIM_FARE_SPEED_KMH", 24, 5, 120),
    trafficBps: integer("SIM_FARE_TRAFFIC_BPS", 10000, 10000, 30000),
  };
}
export function surgeBasisPoints({ demand, supply }: Market) {
  if (
    !Number.isSafeInteger(demand) ||
    !Number.isSafeInteger(supply) ||
    demand < 0 ||
    supply < 0
  )
    throw new Error("Invalid market counts");
  if (supply === 0 || demand <= supply) return 10000;
  if (demand <= supply * 2) return 12500;
  if (demand <= supply * 3) return 15000;
  return 20000;
}
export function estimate(
  data: QuoteInput,
  market: Market = { demand: 1, supply: 1 },
  rates = loadTariff(),
  route: RoadRoute | null = null,
) {
  validateTrip(data);
  const product = rideProduct(data.rideType);
  if (data.passengers > product.capacity)
    throw new ServiceError(
      "This ride category cannot carry that many passengers.",
      400,
    );
  const scaled = (value: number) =>
    Math.round((value * product.fareBps) / 10000);
  rates = {
    ...rates,
    base: scaled(rates.base),
    perKm: scaled(rates.perKm),
    perMinute: scaled(rates.perMinute),
    minimum: scaled(rates.minimum),
  };
  const direct = distanceKm(data.pickup, data.destination);
  if (direct < 0.2 || direct > 100)
    throw new ServiceError(
      "Choose locations between 0.2 and 100 km apart for this simulator.",
      400,
    );
  const km = route
      ? Math.round(route.distanceMeters / 10) / 100
      : Math.round(((direct * rates.routeFactorBps) / 10000) * 100) / 100,
    minutes = route
      ? Math.max(1, Math.ceil(route.durationSeconds / 60))
      : Math.max(
          3,
          Math.ceil(((km / rates.speedKmh) * 60 * rates.trafficBps) / 10000),
        );
  const base = rates.base,
    distance = Math.round(km * rates.perKm),
    time = minutes * rates.perMinute,
    subtotal = base + distance + time,
    surgeBps = surgeBasisPoints(market),
    surgeAmount = Math.round((subtotal * (surgeBps - 10000)) / 10000),
    minimumAdjustment = Math.max(0, rates.minimum - subtotal - surgeAmount),
    beforeTax =
      subtotal +
      surgeAmount +
      minimumAdjustment +
      rates.bookingFee +
      rates.tolls +
      rates.surcharge,
    tax = Math.round((beforeTax * rates.taxBps) / 10000),
    total = beforeTax + tax;
  if (!Number.isSafeInteger(total) || total > 2147483647)
    throw new ServiceError(
      "Fare configuration exceeds the supported amount.",
      503,
    );
  return {
    currency: "INR",
    base,
    distance,
    time,
    minimumAdjustment,
    surgeAmount,
    surgeMultiplier: surgeBps / 10000,
    bookingFee: rates.bookingFee,
    tolls: rates.tolls,
    surcharge: rates.surcharge,
    tax,
    total,
    distanceKm: km,
    durationMinutes: minutes,
    pricingVersion: "upfront-demo-v3",
    rideType: product.id,
    rideName: product.name,
    categoryMultiplier: product.fareBps / 10000,
    routeSource: route ? "google" : "demo",
    rates,
    market: {
      ...market,
      radiusKm: 10,
      availability: market.supply > 0 ? "available" : "no_drivers",
    },
    method: route
      ? "Uber-style upfront pricing with Google driving distance/time and demo INR rates. Traffic unaware; not an official Uber tariff."
      : "Uber-style upfront pricing with local supply/demand; demo INR rates, approximate route/time and configured extras. Not an official Uber tariff.",
  };
}
