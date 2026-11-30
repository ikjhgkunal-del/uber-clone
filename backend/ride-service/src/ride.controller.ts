import type { FastifyInstance } from "fastify";
import { requireIdentity } from "@uber-clone/shared/http";
import * as schema from "./ride.validation.js";
import * as service from "./ride.service.js";
import type { QuoteInput } from "./ride.model.js";
export async function rideRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireIdentity());
  // This restricted browser key is intentionally returned to signed-in web clients.
  app.get("/maps/config", async () => ({
    browserKey: process.env.GOOGLE_MAPS_BROWSER_KEY ?? "",
    mapId: process.env.GOOGLE_MAPS_MAP_ID ?? "DEMO_MAP_ID",
  }));
  app.post<{ Body: QuoteInput }>(
    "/quote-options",
    {
      schema: { body: schema.quoteBody },
      config: { rateLimit: { max: 15, timeWindow: "1 minute" } },
    },
    async (r, p) =>
      p.code(201).send(await service.quoteOptions(r.principal, r.body)),
  );
  app.post<{ Body: QuoteInput }>(
    "/quotes",
    {
      schema: { body: schema.quoteBody },
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
    },
    async (r, p) =>
      p.code(201).send({ quote: await service.quote(r.principal, r.body) }),
  );
  app.post<{
    Body: { quoteId: string };
    Headers: { "idempotency-key": string };
  }>(
    "/",
    { schema: { body: schema.bookingBody, headers: schema.bookingHeaders } },
    async (r, p) =>
      p.code(201).send({
        ride: await service.book(
          r.principal,
          r.body.quoteId,
          r.headers["idempotency-key"],
          r.headers.authorization!,
        ),
      }),
  );
  app.get("/active", async (r) => ({
    ride: await service.active(r.principal),
  }));
  app.get<{ Querystring: { cursor?: string } }>(
    "/history",
    { schema: { querystring: schema.historyQuery } },
    async (r) => service.history(r.principal, r.query.cursor),
  );
  app.get("/offers", async (r) => ({
    offers: await service.offers(r.principal),
  }));
  app.post<{ Params: { id: string } }>(
    "/offers/:id/decline",
    { schema: { params: schema.idParams } },
    async (r) => service.decline(r.principal, r.params.id),
  );
  app.post<{ Params: { id: string } }>(
    "/:id/accept",
    { schema: { params: schema.idParams } },
    async (r) => ({ ride: await service.accept(r.principal, r.params.id) }),
  );
  app.get<{ Params: { id: string } }>(
    "/:id/route",
    {
      schema: { params: schema.idParams },
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (r) => ({
      route: await service.routeForRide(r.principal, r.params.id),
    }),
  );
  app.get<{ Params: { id: string } }>(
    "/:id",
    { schema: { params: schema.idParams } },
    async (r) => ({ ride: await service.getRide(r.principal, r.params.id) }),
  );
  for (const action of ["arrive", "start", "complete", "cancel"])
    app.post<{
      Params: { id: string };
      Body: { version: number; reason?: string };
    }>(
      "/:id/" + action,
      {
        schema: {
          params: schema.idParams,
          body: action === "cancel" ? schema.cancelBody : schema.versionBody,
        },
      },
      async (r) => ({
        ride: await service.change(
          r.principal,
          r.params.id,
          r.body.version,
          action,
          r.body.reason,
        ),
      }),
    );
  app.post<{ Params: { id: string }; Body: { version: number } }>(
    "/:id/simulate",
    { schema: { params: schema.idParams, body: schema.versionBody } },
    async (r) => service.simulate(r.principal, r.params.id, r.body.version),
  );
}
