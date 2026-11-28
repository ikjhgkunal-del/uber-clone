import type { FastifyInstance } from "fastify";
import { requireIdentity } from "@uber-clone/shared/http";
import * as service from "./notification.service.js";
export async function notificationRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireIdentity());
  app.get<{ Querystring: { cursor?: string; unread?: string } }>(
    "/",
    {
      schema: {
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            cursor: { type: "string", format: "uuid" },
            unread: { type: "string", enum: ["true", "false"] },
          },
        },
      },
    },
    (r) =>
      service.inbox(r.principal, r.query.cursor, r.query.unread === "true"),
  );
  app.get("/preferences", async (r) => ({
    preferences: await service.preferences(r.principal),
  }));
  app.put<{ Body: { emailEnabled: boolean } }>(
    "/preferences",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["emailEnabled"],
          properties: { emailEnabled: { type: "boolean" } },
        },
      },
    },
    async (r) => ({
      preferences: await service.setPreferences(
        r.principal,
        r.body.emailEnabled,
      ),
    }),
  );
  app.post<{ Params: { id: string } }>(
    "/:id/read",
    {
      schema: {
        params: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string", format: "uuid" } },
        },
      },
    },
    (r) => service.markRead(r.principal, r.params.id),
  );
  app.post<{ Body: { before: string } }>(
    "/read-all",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["before"],
          properties: { before: { type: "string", format: "date-time" } },
        },
      },
    },
    async (r) => {
      await service.pool.query(
        "UPDATE notifications.messages SET read_at=now() WHERE user_id=$1 AND role=$2 AND read_at IS NULL AND created_at<=$3",
        [r.principal.id, r.principal.role, r.body.before],
      );
      return { read: true };
    },
  );
}
