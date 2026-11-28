import { instrumentApp } from "@uber-clone/shared/metrics";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import websocket from "@fastify/websocket";
import Fastify from "fastify";
import { socketRoutes, socketConnectionCount } from "./socket.js";
const app = Fastify({
  trustProxy: (_address, hop) => hop === 0,
  logger: {
    serializers: {
      req: (r) => ({ method: r.method, url: r.url?.split("?")[0] }),
    },
    redact: ["req.headers.authorization", "req.headers.cookie"],
  },
  bodyLimit: 16384,
});
const metrics = instrumentApp(app, "realtime-service", {
  readiness: async () => {
    const r = await fetch(
      (process.env.RIDE_SERVICE_URL ?? "http://ride-service:3004") + "/ready",
      { signal: AbortSignal.timeout(3000) },
    );
    if (!r.ok) throw new Error("Ride unavailable");
  },
});
metrics.gauge(
  "uber_websocket_connections",
  "Current WebSocket connections including authentication in progress",
  socketConnectionCount,
);
await app.register(helmet);
await app.register(cors, { origin: false });
await app.register(websocket, {
  options: { maxPayload: 16384, perMessageDeflate: false },
});
app.get("/health", async () => ({ service: "realtime-service", status: "ok" }));
app.get("/ready", async (_, reply) => {
  try {
    const response = await fetch(
      (process.env.RIDE_SERVICE_URL ?? "http://ride-service:3004") + "/ready",
      { signal: AbortSignal.timeout(3000) },
    );
    if (!response.ok) throw new Error();
    return { status: "ready" };
  } catch {
    return reply.code(503).send({ status: "unavailable" });
  }
});
await app.register(socketRoutes);
await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 3006) });
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    void app.close();
  });
