import { distanceKm } from "@uber-clone/shared/geo";
import type { QuoteInput } from "./ride.model.js";
import { pool } from "./ride.model.js";
import { candidates } from "./driver.client.js";
export async function marketContext(data: QuoteInput) {
  const supply = await candidates(data.pickup, data.passengers);
  const waiting = (
    await pool.query(
      "SELECT pickup FROM rides.rides WHERE status='searching' AND search_expires_at>now() ORDER BY created_at DESC LIMIT 1000",
    )
  ).rows;
  return {
    demand:
      1 + waiting.filter((r) => distanceKm(r.pickup, data.pickup) <= 10).length,
    supply: supply.candidates.length,
  };
}
