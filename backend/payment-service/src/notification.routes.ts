import type { FastifyInstance } from "fastify";
import { requireInternal } from "@uber-clone/shared/internal";
import { pool } from "./payment.model.js";
export async function notificationSourceRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireInternal);
  app.get(
    "/internal/notifications",
    { config: { rateLimit: { max: 1200, timeWindow: "1 minute" } } },
    async () => ({
      events: (
        await pool.query(
          'SELECT a.id AS "eventId",\'payment.\'||a.outcome AS type,p.id AS "referenceId",p.customer_id AS "customerId",p.driver_id AS "driverId",a.created_at AS "occurredAt" FROM payments.attempts a JOIN payments.payments p ON p.id=a.payment_id WHERE a.notification_delivered_at IS NULL ORDER BY a.created_at,a.id LIMIT 50',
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
        "UPDATE payments.attempts SET notification_delivered_at=now() WHERE id=ANY($1::uuid[]) AND notification_delivered_at IS NULL",
        [r.body.ids],
      );
      return { acknowledged: true };
    },
  );
}
