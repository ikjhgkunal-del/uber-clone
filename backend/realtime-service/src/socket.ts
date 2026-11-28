import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
const origins = () =>
  (
    process.env.CORS_ORIGIN ?? "http://localhost:8080,http://localhost:5173"
  ).split(",");
const sockets = new Set<WebSocket>();
const connections = new Map<string, number>();
export const socketConnectionCount = () => sockets.size;
export async function socketRoutes(app: FastifyInstance) {
  app.addHook("preClose", async () => {
    for (const socket of sockets) socket.close(1001, "Server restarting");
  });
  app.get(
    "/ws",
    {
      websocket: true,
      preValidation: async (request, reply) => {
        if (
          !request.headers.origin ||
          !origins().includes(request.headers.origin)
        )
          return reply.code(403).send({ message: "Origin not allowed." });
        if (request.url.includes("?"))
          return reply
            .code(400)
            .send({ message: "Query parameters are not supported." });
        if ((connections.get(request.ip) ?? 0) >= 8 || sockets.size >= 200)
          return reply.code(503).send({ message: "Live updates are busy." });
      },
    },
    (socket, request) => {
      sockets.add(socket);
      connections.set(request.ip, (connections.get(request.ip) ?? 0) + 1);
      let token = "",
        rideId: string | null = null,
        authenticated = false,
        busy = false,
        closed = false;
      let recovering = false;
      let previous = "",
        messages = 0;
      const abort = new AbortController();
      const deadline = setTimeout(
        () => socket.close(4401, "Authentication required"),
        5000,
      );
      let alive = true;
      socket.on("pong", () => {
        alive = true;
      });
      const heartbeat = setInterval(() => {
        if (!alive) socket.terminate();
        else {
          alive = false;
          socket.ping();
        }
      }, 30000);
      const budget = setInterval(() => {
        messages = 0;
      }, 10000);
      const send = (value: unknown) => {
        if (socket.readyState === 1) {
          if (socket.bufferedAmount > 262144)
            socket.close(1013, "Slow connection");
          else socket.send(JSON.stringify(value));
        }
      };
      const read = async (base: string, path: string) => {
        const response = await fetch(base.replace(/\/$/, "") + path, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(4000)]),
        });
        if ([401, 403, 404].includes(response.status)) {
          socket.close(
            response.status === 401 ? 4401 : 4403,
            "Session or subscription no longer available",
          );
          throw new Error("denied");
        }
        if (!response.ok) throw new Error("unavailable");
        return response.json();
      };
      async function update() {
        if (!authenticated || busy || closed) return;
        busy = true;
        try {
          const identity = (await read(
            process.env.AUTH_SERVICE_URL ?? "http://auth-service:3001",
            "/me",
          )) as { user: { role: string } };
          const base =
            process.env.RIDE_SERVICE_URL ?? "http://ride-service:3004";
          const trip = await read(base, rideId ? "/" + rideId : "/active");
          const offers =
            identity.user.role === "driver"
              ? await read(base, "/offers")
              : undefined;
          if (recovering) {
            send({ type: "ready" });
            recovering = false;
          }
          const state = JSON.stringify({ trip, ...(offers ? { offers } : {}) });
          if (!closed && state !== previous) {
            previous = state;
            send({ type: "snapshot", ...JSON.parse(state) });
          }
        } catch {
          recovering = true;
          if (!closed && socket.readyState === 1)
            send({
              type: "unavailable",
              message:
                "Live updates are temporarily unavailable. Polling remains available.",
            });
        } finally {
          busy = false;
        }
      }
      socket.on("message", (raw: Buffer) => {
        if (++messages > 10) {
          socket.close(1008, "Too many messages");
          return;
        }
        try {
          const message = JSON.parse(raw.toString());
          if (
            authenticated ||
            message.type !== "authenticate" ||
            typeof message.token !== "string" ||
            message.token.length < 1 ||
            message.token.length > 8192 ||
            (message.rideId != null &&
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                message.rideId,
              ))
          )
            throw new Error();
          token = message.token;
          rideId = message.rideId ?? null;
          authenticated = true;
          clearTimeout(deadline);
          void update();
        } catch {
          socket.close(1008, "Invalid message");
        }
      });
      const timer = setInterval(() => {
        void update();
      }, 1500);
      socket.on("error", () => socket.terminate());
      socket.on("close", () => {
        closed = true;
        token = "";
        abort.abort();
        clearTimeout(deadline);
        clearInterval(timer);
        clearInterval(budget);
        clearInterval(heartbeat);
        sockets.delete(socket);
        connections.set(
          request.ip,
          Math.max(0, (connections.get(request.ip) ?? 1) - 1),
        );
        if (!connections.get(request.ip)) connections.delete(request.ip);
      });
    },
  );
}
