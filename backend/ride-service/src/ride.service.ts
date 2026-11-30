import {
  rideProduct,
  rideProducts,
  publicProducts,
} from "@uber-clone/shared/ride-products";
import { marketContext, marketContexts } from "./pricing.service.js";
import type { PoolClient } from "pg";
import type { Principal } from "@uber-clone/shared/http";
import { ServiceError } from "@uber-clone/shared/errors";
import { distanceKm } from "@uber-clone/shared/geo";
import { pool, rideColumns, terminal, type QuoteInput } from "./ride.model.js";
import { estimate } from "./fare.service.js";
import * as drivers from "./driver.client.js";
import { roadRoute } from "./routing.service.js";
export async function transaction<T>(action: (c: PoolClient) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const result = await action(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function event(c: PoolClient, ride: any, type: string) {
  await c.query(
    "INSERT INTO rides.events(ride_id,type,payload) VALUES($1,$2,$3)",
    [
      ride.id,
      type,
      JSON.stringify({
        rideId: ride.id,
        customerId: ride.customerId,
        driverId: ride.driverId,
        status: ride.status,
        version: ride.version,
        amount: ride.fare.total,
        currency: ride.fare.currency,
      }),
    ],
  );
}
export function verified(user: Principal, role?: "customer" | "driver") {
  if (role && user.role !== role)
    throw new ServiceError("This action is not available for your role.", 403);
  if (!user.emailVerified)
    throw new ServiceError(
      "Verify your email in Sign-in & security before requesting or accepting a ride.",
      403,
    );
}
async function saveQuote(
  c: Pick<PoolClient, "query">,
  user: Principal,
  data: QuoteInput,
  fare: ReturnType<typeof estimate>,
) {
  return (
    await c.query(
      'INSERT INTO rides.quotes(customer_id,pickup,destination,passengers,fare,ride_type) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,pickup,destination,passengers,ride_type AS "rideType",fare,expires_at AS "expiresAt"',
      [
        user.id,
        JSON.stringify({ ...data.pickup, label: data.pickup.label.trim() }),
        JSON.stringify({
          ...data.destination,
          label: data.destination.label.trim(),
        }),
        data.passengers,
        JSON.stringify(fare),
        data.rideType ?? "car",
      ],
    )
  ).rows[0];
}
export async function quote(user: Principal, data: QuoteInput) {
  verified(user, "customer");
  const product = rideProduct(data.rideType);
  if (data.passengers > product.capacity)
    throw new ServiceError(
      "This ride category cannot carry that many passengers.",
      400,
    );
  const [route, market] = await Promise.all([
    roadRoute(data),
    marketContext(data),
  ]);
  return {
    ...(await saveQuote(
      pool,
      user,
      data,
      estimate(data, market, undefined, route),
    )),
    route,
  };
}
export async function quoteOptions(user: Principal, data: QuoteInput) {
  verified(user, "customer");
  const [route, markets] = await Promise.all([
    roadRoute(data),
    marketContexts(data),
  ]);
  const quotes = await transaction(async (c) => {
    const result = [];
    for (const product of rideProducts.filter(
      (p) => p.capacity >= data.passengers,
    )) {
      const input = { ...data, rideType: product.id };
      const q = await saveQuote(
        c,
        user,
        input,
        estimate(input, markets[product.id], undefined, route),
      );
      result.push({
        ...q,
        product: publicProducts().find((p) => p.id === product.id),
      });
    }
    return result;
  });
  return { quotes, route };
}
export async function routeForRide(user: Principal, id: string) {
  const ride = await owned(user, id);
  return roadRoute(ride);
}
async function passenger(user: Principal, authorization: string) {
  const base = process.env.USER_SERVICE_URL ?? "http://user-service:3002";
  try {
    const responses = await Promise.all(
      ["/me", "/me/preferences"].map((path) =>
        fetch(base + path, {
          headers: { authorization },
          signal: AbortSignal.timeout(4000),
        }),
      ),
    );
    if (responses.some((r) => !r.ok)) throw new Error();
    const [p, s] = await Promise.all(responses.map((r) => r.json()));
    return {
      name: p.profile.name,
      preferences: {
        quietRide: s.preferences.quietRide,
        coolTemperature: s.preferences.coolTemperature,
        assistanceNeeded: s.preferences.assistanceNeeded,
      },
    };
  } catch {
    throw new ServiceError(
      "Passenger details are temporarily unavailable. Please try again.",
      503,
    );
  }
}
export async function book(
  user: Principal,
  quoteId: string,
  key: string,
  authorization: string,
) {
  verified(user, "customer");
  const existing = (
    await pool.query(
      `SELECT ${rideColumns},quote_id FROM rides.rides WHERE customer_id=$1 AND idempotency_key=$2`,
      [user.id, key],
    )
  ).rows[0];
  if (existing) {
    if (existing.quote_id !== quoteId)
      throw new ServiceError(
        "This request key was already used for another quote.",
        409,
      );
    delete existing.quote_id;
    return existing;
  }
  const details = await passenger(user, authorization);
  try {
    return await transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        "rider-" + user.id,
      ]);
      const previous = (
        await c.query(
          `SELECT ${rideColumns},quote_id FROM rides.rides WHERE customer_id=$1 AND idempotency_key=$2`,
          [user.id, key],
        )
      ).rows[0];
      if (previous) {
        if (previous.quote_id !== quoteId)
          throw new ServiceError(
            "This request key was already used for another quote.",
            409,
          );
        delete previous.quote_id;
        return previous;
      }
      const q = (
        await c.query(
          "SELECT * FROM rides.quotes WHERE id=$1 AND customer_id=$2 FOR UPDATE",
          [quoteId, user.id],
        )
      ).rows[0];
      if (!q) throw new ServiceError("Fare quote not found.", 404);
      if (new Date(q.expires_at).getTime() <= Date.now())
        throw new ServiceError(
          "This fare quote expired. Get a new estimate.",
          409,
        );
      if (
        (
          await c.query(
            "SELECT 1 FROM rides.rides WHERE customer_id=$1 AND status=ANY($2::text[])",
            [user.id, ["searching", "accepted", "arrived", "in_progress"]],
          )
        ).rowCount
      )
        throw new ServiceError(
          "You already have an active ride. Open your current ride.",
          409,
        );
      const ride = (
        await c.query(
          `INSERT INTO rides.rides(quote_id,customer_id,passenger_name,preferences,pickup,destination,passengers,fare,idempotency_key,ride_type) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${rideColumns}`,
          [
            quoteId,
            user.id,
            details.name,
            JSON.stringify(details.preferences),
            JSON.stringify(q.pickup),
            JSON.stringify(q.destination),
            q.passengers,
            JSON.stringify(q.fare),
            key,
            q.ride_type,
          ],
        )
      ).rows[0];
      await event(c, ride, "ride.requested");
      return ride;
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505")
      throw new ServiceError(
        "This quote was already booked or you have an active ride.",
        409,
      );
    throw e;
  }
}
export async function owned(user: Principal, id: string, c?: PoolClient) {
  const ride = (
    await (c ?? pool).query(
      `SELECT ${rideColumns} FROM rides.rides WHERE id=$1 AND ${user.role === "customer" ? "customer_id" : "driver_id"}=$2${c ? " FOR UPDATE" : ""}`,
      [id, user.id],
    )
  ).rows[0];
  if (!ride) throw new ServiceError("Ride not found.", 404);
  return ride;
}
export async function getRide(user: Principal, id: string) {
  const ride = await owned(user, id);
  if (ride.driverId && !terminal.includes(ride.status)) {
    try {
      const { driver } = await drivers.driverSnapshot(ride.driverId);
      ride.driverLocation = driver.location;
      ride.driverOnline = driver.online;
    } catch {
      ride.locationUnavailable = true;
    }
  }
  return ride;
}
export async function active(user: Principal) {
  return (
    (
      await pool.query(
        `SELECT ${rideColumns} FROM rides.rides WHERE ${user.role === "customer" ? "customer_id" : "driver_id"}=$1 AND status=ANY($2::text[]) ORDER BY created_at DESC LIMIT 1`,
        [user.id, ["searching", "accepted", "arrived", "in_progress"]],
      )
    ).rows[0] ?? null
  );
}
export async function history(user: Principal, cursor?: string) {
  const owner = user.role === "customer" ? "customer_id" : "driver_id";
  let before: any = null;
  if (cursor) {
    before = (
      await pool.query(
        `SELECT created_at,id FROM rides.rides WHERE id=$1 AND ${owner}=$2`,
        [cursor, user.id],
      )
    ).rows[0];
    if (!before) throw new ServiceError("History cursor not found.", 400);
  }
  const result = await pool.query(
    `SELECT ${rideColumns} FROM rides.rides WHERE ${owner}=$1 AND status=ANY($2::text[]) ${before ? "AND (created_at,id)<($3::timestamptz,$4::uuid)" : ""} ORDER BY created_at DESC,id DESC LIMIT 21`,
    [user.id, terminal, ...(before ? [before.created_at, before.id] : [])],
  );
  return {
    rides: result.rows.slice(0, 20),
    nextCursor: result.rows.length > 20 ? result.rows[19].id : null,
  };
}
export async function offers(user: Principal) {
  verified(user, "driver");
  let snapshot;
  try {
    snapshot = await drivers.driverSnapshot(user.id);
  } catch (error) {
    if (error instanceof ServiceError && error.statusCode === 404) return [];
    throw error;
  }
  if (!snapshot.driver.online) return [];
  return (
    await pool.query(
      `SELECT o.id AS "offerId",o.expires_at AS "offerExpiresAt",r.id,r.pickup,r.destination,r.passengers,r.ride_type AS "rideType",r.fare,r.preferences,r.passenger_name AS "passengerName" FROM rides.offers o JOIN rides.rides r ON r.id=o.ride_id WHERE o.driver_id=$1 AND o.status='pending' AND o.expires_at>now() AND r.status='searching' AND r.search_expires_at>now() AND r.ride_type=$2 AND r.passengers<=$3 ORDER BY o.created_at LIMIT 1`,
      [
        user.id,
        snapshot.driver.vehicle.vehicleType,
        snapshot.driver.vehicle.seats,
      ],
    )
  ).rows;
}
export async function decline(user: Principal, id: string) {
  verified(user, "driver");
  const result = await pool.query(
    "UPDATE rides.offers SET status='declined' WHERE id=$1 AND driver_id=$2 AND status='pending' AND expires_at>now() RETURNING id",
    [id, user.id],
  );
  if (!result.rowCount)
    throw new ServiceError("This offer is no longer available.", 404);
  return { declined: true };
}
export async function accept(user: Principal, id: string) {
  verified(user, "driver");
  let reserved = false;
  try {
    return await transaction(async (c) => {
      const ride = (
        await c.query(
          `SELECT ${rideColumns} FROM rides.rides WHERE id=$1 FOR UPDATE`,
          [id],
        )
      ).rows[0];
      if (
        ride?.driverId === user.id &&
        ["accepted", "arrived", "in_progress"].includes(ride.status)
      )
        return ride;
      const offer = (
        await c.query(
          "SELECT id FROM rides.offers WHERE ride_id=$1 AND driver_id=$2 AND status='pending' AND expires_at>now() FOR UPDATE",
          [id, user.id],
        )
      ).rows[0];
      if (!ride || !offer)
        throw new ServiceError("Ride offer not found or expired.", 404);
      if (
        ride.status !== "searching" ||
        new Date(ride.searchExpiresAt).getTime() <= Date.now()
      )
        throw new ServiceError("This ride is no longer available.", 409);
      const { driver } = await drivers.reserveDriver(
        user.id,
        id,
        ride.rideType,
        ride.passengers,
      );
      reserved = true;
      if (driver.vehicle.vehicleType !== ride.rideType)
        throw new ServiceError(
          "Your active vehicle does not match this ride category.",
          409,
        );
      if (driver.vehicle.seats < ride.passengers)
        throw new ServiceError("Your active vehicle has too few seats.", 409);
      const snapshot = {
        id: driver.id,
        name: driver.name,
        vehicle: driver.vehicle,
      };
      const updated = (
        await c.query(
          `UPDATE rides.rides SET driver_id=$1,driver_snapshot=$2,status='accepted',version=version+1,accepted_at=now(),updated_at=now() WHERE id=$3 RETURNING ${rideColumns}`,
          [user.id, JSON.stringify(snapshot), id],
        )
      ).rows[0];
      await c.query(
        "UPDATE rides.offers SET status=CASE WHEN driver_id=$1 THEN 'accepted' ELSE 'withdrawn' END WHERE ride_id=$2 AND status='pending'",
        [user.id, id],
      );
      await event(c, updated, "ride.accepted");
      return updated;
    });
  } catch (e) {
    if (reserved) {
      try {
        // A lost COMMIT acknowledgement must not release a successfully assigned driver.
        const committed = (
          await pool.query(
            "SELECT 1 FROM rides.rides WHERE id=$1 AND driver_id=$2 AND status IN ('accepted','arrived','in_progress')",
            [id, user.id],
          )
        ).rowCount;
        if (!committed) await drivers.releaseDriver(user.id, id);
      } catch {
        /* Reconciliation releases a reservation left behind by a failed transaction. */
      }
    }
    if ((e as { code?: string }).code === "23505")
      throw new ServiceError("You already have an active ride.", 409);
    throw e;
  }
}
export async function change(
  user: Principal,
  id: string,
  version: number,
  action: string,
  reason?: string,
) {
  return transaction(async (c) => {
    const ride = await owned(user, id, c);
    if (ride.version !== version)
      throw new ServiceError(
        "This ride changed. Refresh it before trying again.",
        409,
      );
    if (terminal.includes(ride.status))
      throw new ServiceError("This ride has already ended.", 409);
    let status: string, column: string;
    if (action === "cancel") {
      status = "cancelled";
      column = "cancelled_at";
    } else {
      verified(user, "driver");
      const transitions: Record<string, [string, string, string]> = {
        arrive: ["accepted", "arrived", "arrived_at"],
        start: ["arrived", "in_progress", "started_at"],
        complete: ["in_progress", "completed", "completed_at"],
      };
      const next = transitions[action];
      if (!next || ride.status !== next[0])
        throw new ServiceError("This ride cannot move to that step yet.", 409);
      [, status, column] = next;
      if (action !== "start") {
        const { driver } = await drivers.driverSnapshot(user.id);
        const target = action === "arrive" ? ride.pickup : ride.destination;
        if (
          !driver.online ||
          !driver.location ||
          distanceKm(driver.location, target) > 0.3
        )
          throw new ServiceError(
            "Move the simulated car to " +
              (action === "arrive" ? "the pickup" : "the destination") +
              " first.",
            409,
          );
      }
    }
    const updated = (
      await c.query(
        `UPDATE rides.rides SET status=$1,${column}=now(),version=version+1,updated_at=now(),cancellation_reason=$2,cancelled_by=$3,release_pending=$4 WHERE id=$5 RETURNING ${rideColumns}`,
        [
          status,
          reason?.trim() ?? null,
          action === "cancel" ? user.role : null,
          terminal.includes(status) && Boolean(ride.driverId),
          id,
        ],
      )
    ).rows[0];
    if (action === "cancel")
      await c.query(
        "UPDATE rides.offers SET status='withdrawn' WHERE ride_id=$1 AND status='pending'",
        [id],
      );
    await event(c, updated, "ride." + status);
    return updated;
  });
}
export async function simulate(user: Principal, id: string, version: number) {
  verified(user, "driver");
  return transaction(async (c) => {
    const ride = await owned(user, id, c);
    if (ride.version !== version)
      throw new ServiceError("This ride changed. Refresh before moving.", 409);
    if (!["accepted", "in_progress"].includes(ride.status))
      throw new ServiceError(
        "The car can move only toward pickup or during a trip.",
        409,
      );
    const { driver } = await drivers.driverSnapshot(user.id);
    if (!driver.online || !driver.location)
      throw new ServiceError(
        "Go online in Availability before moving the demo car.",
        409,
      );
    const target = ride.status === "accepted" ? ride.pickup : ride.destination;
    const km = distanceKm(driver.location, target);
    const fraction = km === 0 ? 1 : Math.min(1, Math.max(0.35, 0.25 / km));
    const point = {
      latitude:
        driver.location.latitude +
        (target.latitude - driver.location.latitude) * fraction,
      longitude:
        driver.location.longitude +
        (target.longitude - driver.location.longitude) * fraction,
    };
    return drivers.moveDriver(user.id, id, point);
  });
}
