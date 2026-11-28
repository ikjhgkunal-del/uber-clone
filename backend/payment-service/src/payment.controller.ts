import type { FastifyInstance } from "fastify";
import { requireIdentity } from "@uber-clone/shared/http";
import { requireInternal } from "@uber-clone/shared/internal";
import * as schema from "./payment.validation.js";
import * as service from "./payment.service.js";
import type { CompletionEvent, PreferenceInput } from "./payment.model.js";
export async function paymentInternalRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireInternal);
  app.post<{ Body: CompletionEvent }>(
    "/internal/ride-completed",
    {
      config: { rateLimit: { max: 1200, timeWindow: "1 minute" } },
      schema: { body: schema.eventBody },
    },
    async (r) => {
      const p = await service.processCompletion(r.body);
      return { paymentId: p.id, status: p.status };
    },
  );
}
export async function paymentRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireIdentity());
  app.register(async (customer) => {
    customer.addHook("preHandler", async (r, p) => {
      if (r.principal.role !== "customer")
        return p
          .code(403)
          .send({ message: "Payment settings belong to passenger accounts." });
    });
    customer.get("/preferences", async (r) => ({
      preferences: await service.preferences(r.principal.id),
    }));
    customer.put<{ Body: PreferenceInput }>(
      "/preferences",
      { schema: { body: schema.preferencesBody } },
      async (r) => ({
        preferences: await service.updatePreferences(r.principal.id, r.body),
      }),
    );
  });
  app.get<{ Querystring: { cursor?: string } }>(
    "/history",
    { schema: { querystring: schema.historyQuery } },
    async (r) => service.history(r.principal, r.query.cursor),
  );
  app.get<{ Params: { rideId: string } }>(
    "/rides/:rideId",
    { schema: { params: schema.rideParams } },
    async (r) => service.forRide(r.principal, r.params.rideId),
  );
  app.get<{ Params: { id: string } }>(
    "/:id",
    { schema: { params: schema.idParams } },
    async (r) => ({
      payment: service.view(
        await service.owned(r.principal, r.params.id),
        r.principal.role,
      ),
    }),
  );
  app.post<{
    Params: { id: string };
    Body: { version: number };
    Headers: { "idempotency-key": string };
  }>(
    "/:id/retry",
    {
      schema: {
        params: schema.idParams,
        body: schema.retryBody,
        headers: schema.retryHeaders,
      },
    },
    async (r) => ({
      payment: service.view(
        await service.retry(
          r.principal,
          r.params.id,
          r.headers["idempotency-key"],
          r.body.version,
        ),
        r.principal.role,
      ),
    }),
  );
  app.get<{ Params: { id: string } }>(
    "/:id/receipt",
    { schema: { params: schema.idParams } },
    async (r) => ({ receipt: await service.receipt(r.principal, r.params.id) }),
  );
}
