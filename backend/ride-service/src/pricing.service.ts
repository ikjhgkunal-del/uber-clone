import { distanceKm } from "@uber-clone/shared/geo";
import { rideProducts } from "@uber-clone/shared/ride-products";
import type { QuoteInput } from "./ride.model.js";
import { pool } from "./ride.model.js";
import { candidates } from "./driver.client.js";
export async function marketContexts(data: QuoteInput) {
  const supply = await candidates(data.pickup, data.passengers, data.rideType);
  const waiting = (
    await pool.query(
      "SELECT pickup,ride_type FROM rides.rides WHERE status='searching' AND search_expires_at>now() ORDER BY created_at DESC LIMIT 1000",
    )
  ).rows;
  return Object.fromEntries(
    rideProducts.map((p) => [
      p.id,
      {
        demand:
          1 +
          waiting.filter(
            (r) =>
              r.ride_type === p.id && distanceKm(r.pickup, data.pickup) <= 10,
          ).length,
        supply: (
          supply.byType?.[p.id] ??
          (p.id === (data.rideType ?? "car") ? supply.candidates : [])
        ).length,
      },
    ]),
  );
}
export async function marketContext(data: QuoteInput) {
  return (await marketContexts(data))[data.rideType ?? "car"];
}
