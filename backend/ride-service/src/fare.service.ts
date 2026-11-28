import { distanceKm } from "@uber-clone/shared/geo";
import { ServiceError } from "@uber-clone/shared/errors";
import type { QuoteInput } from "./ride.model.js";
export function estimate(data: QuoteInput) {
  const direct = distanceKm(data.pickup, data.destination);
  if (direct < 0.2 || direct > 100)
    throw new ServiceError(
      "Choose locations between 0.2 and 100 km apart for this simulator.",
      400,
    );
  const km = Math.round(direct * 1.3 * 100) / 100;
  const minutes = Math.max(3, Math.ceil((km / 24) * 60));
  const base = 5000,
    distance = Math.round(km * 1200),
    time = minutes * 200,
    subtotal = base + distance + time,
    minimumAdjustment = Math.max(0, 8000 - subtotal);
  return {
    currency: "INR",
    base,
    distance,
    time,
    minimumAdjustment,
    total: subtotal + minimumAdjustment,
    distanceKm: km,
    durationMinutes: minutes,
    pricingVersion: "sim-v1",
    method:
      "Straight-line distance × 1.3; simulated fixed fare, no payment charged.",
  };
}
