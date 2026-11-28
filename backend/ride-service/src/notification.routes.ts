import type { FastifyInstance } from "fastify";
import { requireInternal } from "@uber-clone/shared/internal";
import { pool } from "./ride.model.js";
export async function notificationSourceRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireInternal);
  app.get(
    "/internal/notifications",
    { config: { rateLimit: { max: 1200, timeWindow: "1 minute" } } },
    async () => ({
      events: (
        await pool.query(
          'SELECT id AS "eventId",type,ride_id AS "referenceId",payload->>\'customerId\' AS "customerId",payload->>\'driverId\' AS "driverId",created_at AS "occurredAt" FROM rides.events WHERE notification_delivered_at IS NULL ORDER BY created_at,id LIMIT 50',
        )
      ).rows,
    }),
  );
  app.post<{ Body: { ids: string[] } }>(
    "/internal/notifications/ack",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["ids"],
          properties: {
            ids: {
              type: "array",
              minItems: 1,
              maxItems: 50,
              uniqueItems: true,
              items: { type: "string", format: "uuid" },
            },
          },
        },
      },
    },
    async (r) => {
      await pool.query(
        "UPDATE rides.events SET notification_delivered_at=now() WHERE id=ANY($1::uuid[]) AND notification_delivered_at IS NULL",
        [r.body.ids],
      );
      return { acknowledged: true };
    },
  );
}
