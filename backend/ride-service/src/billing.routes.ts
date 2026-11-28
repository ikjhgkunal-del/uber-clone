import type { FastifyInstance } from "fastify";
import { requireInternal } from "@uber-clone/shared/internal";
import { pool } from "./ride.model.js";
import { idParams } from "./ride.validation.js";
export async function billingRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireInternal);
  app.get<{ Params: { id: string } }>(
    "/internal/billing/:id",
    {
      config: { rateLimit: { max: 1200, timeWindow: "1 minute" } },
      schema: { params: idParams },
    },
    async (r, p) => {
      const row = (
        await pool.query(
          `SELECT r.id,r.customer_id AS "customerId",r.driver_id AS "driverId",r.status,r.fare,r.pickup,r.destination,r.completed_at AS "completedAt",e.id AS "eventId" FROM rides.rides r JOIN rides.events e ON e.ride_id=r.id AND e.type='ride.completed' WHERE r.id=$1 AND r.status='completed' ORDER BY e.created_at LIMIT 1`,
          [r.params.id],
        )
      ).rows[0];
      return row
        ? { billing: row }
        : p.code(404).send({ message: "Completed ride not found." });
    },
  );
}
