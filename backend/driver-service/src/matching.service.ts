import { rideTypes, rideProduct } from "@uber-clone/shared/ride-products";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { requireInternal } from "@uber-clone/shared/internal";
import { distanceKm, type Point } from "@uber-clone/shared/geo";
import { ServiceError } from "@uber-clone/shared/errors";
import { pool } from "./driver.model.js";
import {
  redis,
  presence,
  storeReady,
  writePresence,
} from "./location.service.js";
import { coordinates, idParams } from "./driver.validation.js";
const internalRateLimit = { rateLimit: { max: 1200, timeWindow: "1 minute" } };
const rideBody = {
  type: "object",
  additionalProperties: false,
  required: ["rideId"],
  properties: {
    rideId: { type: "string", format: "uuid" },
    rideType: { type: "string", enum: rideTypes },
    passengers: { type: "integer", minimum: 1, maximum: 6 },
  },
};
export async function snapshot(id: string, client?: PoolClient) {
  const r = await (client ?? pool).query(
    `SELECT p.user_id AS id,p.display_name AS name,p.phone_number AS phone,p.license_expires AS expiry,p.active_ride_id AS "activeRideId",v.id AS "vehicleId",v.make,v.model,v.color,v.plate,v.seats,v.vehicle_type AS "vehicleType" FROM drivers.driver_profiles p JOIN drivers.vehicles v ON v.user_id=p.user_id AND v.is_active WHERE p.user_id=$1 AND p.phone_number<>'' AND p.license_number<>'' AND p.license_expires>=CURRENT_DATE`,
    [id],
  );
  if (!r.rowCount) return null;
  const location = await presence(id);
  return {
    ...r.rows[0],
    online: Boolean(location),
    location: location
      ? { latitude: location.latitude, longitude: location.longitude }
      : null,
    vehicle: {
      id: r.rows[0].vehicleId,
      make: r.rows[0].make,
      model: r.rows[0].model,
      color: r.rows[0].color,
      plate: r.rows[0].plate,
      seats: r.rows[0].seats,
      vehicleType: r.rows[0].vehicleType,
    },
  };
}
export async function matchingRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireInternal);
  app.post<{ Body: Point & { seats: number; rideType?: string } }>(
    "/internal/candidates",
    {
      config: internalRateLimit,
      schema: {
        body: {
          ...coordinates,
          required: [...coordinates.required, "seats"],
          properties: {
            ...coordinates.properties,
            seats: { type: "integer", minimum: 1, maximum: 6 },
            rideType: { type: "string", enum: rideTypes },
          },
        },
      },
    },
    async (r) => {
      await storeReady();
      const byType: Record<string, { id: string; distanceKm: number }[]> =
        Object.fromEntries(rideTypes.map((type) => [type, []]));
      let inspected = 0;
      for await (const key of redis.scanIterator({
        MATCH: "drivers:online:*",
        COUNT: 100,
      })) {
        if (++inspected > 1000) break;
        const id = key.slice("drivers:online:".length);
        if (!/^[0-9a-f-]{36}$/i.test(id)) continue;
        const driver = await snapshot(id);
        if (
          driver?.online &&
          !driver.activeRideId &&
          driver.vehicle.seats >= r.body.seats
        ) {
          const km = distanceKm(r.body, driver.location);
          if (
            km <= 10 &&
            rideProduct(driver.vehicle.vehicleType).capacity >= r.body.seats
          )
            byType[driver.vehicle.vehicleType].push({
              id: driver.id,
              distanceKm: km,
            });
        }
      }
      for (const type of rideTypes)
        byType[type] = byType[type]
          .sort((a, b) => a.distanceKm - b.distanceKm)
          .slice(0, 20);
      return { candidates: byType[r.body.rideType ?? "car"], byType };
    },
  );
  app.get(
    "/internal/reservations",
    { config: internalRateLimit },
    async () => ({
      reservations: (
        await pool.query(
          'SELECT user_id AS "driverId",active_ride_id AS "rideId",reserved_at AS "reservedAt" FROM drivers.driver_profiles WHERE active_ride_id IS NOT NULL ORDER BY reserved_at LIMIT 1000',
        )
      ).rows,
    }),
  );
  app.get<{ Params: { id: string } }>(
    "/internal/drivers/:id",
    { config: internalRateLimit, schema: { params: idParams } },
    async (r, p) => {
      const driver = await snapshot(r.params.id);
      return driver
        ? { driver }
        : p.code(404).send({ message: "Driver details are unavailable." });
    },
  );
  app.put<{
    Params: { id: string };
    Body: { rideId: string; rideType?: string; passengers?: number };
  }>(
    "/internal/drivers/:id/reservation",
    { config: internalRateLimit, schema: { params: idParams, body: rideBody } },
    async (r) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const row = (
          await c.query(
            "SELECT active_ride_id FROM drivers.driver_profiles WHERE user_id=$1 FOR UPDATE",
            [r.params.id],
          )
        ).rows[0];
        if (!row) throw new ServiceError("Driver not found.", 404);
        if (row.active_ride_id && row.active_ride_id !== r.body.rideId)
          throw new ServiceError("This driver is already on a trip.", 409);
        const driver = await snapshot(r.params.id, c);
        if (!driver?.online)
          throw new ServiceError(
            "This driver is offline or no longer eligible.",
            409,
          );
        if (
          (r.body.rideType && driver.vehicle.vehicleType !== r.body.rideType) ||
          (r.body.passengers && driver.vehicle.seats < r.body.passengers)
        )
          throw new ServiceError(
            "Your active vehicle does not match this ride category or passenger count.",
            409,
          );
        await c.query(
          "UPDATE drivers.driver_profiles SET active_ride_id=$1,reserved_at=COALESCE(reserved_at,now()) WHERE user_id=$2",
          [r.body.rideId, r.params.id],
        );
        await c.query("COMMIT");
        return { driver };
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    },
  );
  app.post<{ Params: { id: string }; Body: { rideId: string } }>(
    "/internal/drivers/:id/release",
    { config: internalRateLimit, schema: { params: idParams, body: rideBody } },
    async (r) => {
      await pool.query(
        "UPDATE drivers.driver_profiles SET active_ride_id=NULL,reserved_at=NULL WHERE user_id=$1 AND active_ride_id=$2",
        [r.params.id, r.body.rideId],
      );
      return { released: true };
    },
  );
  app.put<{ Params: { id: string }; Body: Point & { rideId: string } }>(
    "/internal/drivers/:id/location",
    {
      config: internalRateLimit,
      schema: {
        params: idParams,
        body: {
          ...coordinates,
          required: [...coordinates.required, "rideId"],
          properties: {
            ...coordinates.properties,
            rideId: { type: "string", format: "uuid" },
          },
        },
      },
    },
    async (r) => {
      const active = (
        await pool.query(
          "SELECT active_ride_id FROM drivers.driver_profiles WHERE user_id=$1",
          [r.params.id],
        )
      ).rows[0];
      if (active?.active_ride_id !== r.body.rideId)
        throw new ServiceError("Driver is not assigned to this ride.", 409);
      const current = await presence(r.params.id);
      if (!current)
        throw new ServiceError("Go online before moving the demo car.", 409);
      await writePresence(
        r.params.id,
        {
          ...current,
          latitude: r.body.latitude,
          longitude: r.body.longitude,
          updatedAt: new Date().toISOString(),
        },
        true,
      );
      return {
        location: { latitude: r.body.latitude, longitude: r.body.longitude },
      };
    },
  );
}
