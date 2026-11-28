import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import Fastify from "fastify";
import websocket from "@fastify/websocket";
import WebSocket from "ws";
import { socketRoutes } from "../dist/socket.js";
const origin = "http://localhost:8080";
const rideId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
test(
  "authenticated snapshots, ownership, revocation, recovery and protocol limits",
  { timeout: 30000 },
  async () => {
    let revoked = false,
      unavailable = false,
      version = 1,
      location = 10;
    const source = http.createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      const token = req.headers.authorization;
      if (revoked || !["Bearer customer", "Bearer driver"].includes(token)) {
        res.writeHead(401);
        res.end("{}");
        return;
      }
      if (unavailable) {
        res.writeHead(503);
        res.end("{}");
        return;
      }
      if (req.url === "/me") {
        res.end(
          JSON.stringify({
            user: { role: token === "Bearer driver" ? "driver" : "customer" },
          }),
        );
        return;
      }
      if (req.url === "/offers") {
        res.end(JSON.stringify({ offers: [{ id: rideId }] }));
        return;
      }
      if (req.url !== "/active" && req.url !== "/" + rideId) {
        res.writeHead(404);
        res.end("{}");
        return;
      }
      res.end(
        JSON.stringify({
          ride: { id: rideId, version, driverLocation: { latitude: location } },
        }),
      );
    });
    await new Promise((r) => source.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${source.address().port}`;
    process.env.AUTH_SERVICE_URL = base;
    process.env.RIDE_SERVICE_URL = base;
    process.env.CORS_ORIGIN = origin;
    const app = Fastify();
    await app.register(websocket, { options: { maxPayload: 16384 } });
    await app.register(socketRoutes);
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `ws://127.0.0.1:${app.server.address().port}/ws`,
      clients = [];
    async function connect(token = "customer", id = rideId) {
      const ws = new WebSocket(url, { origin });
      clients.push(ws);
      await new Promise((r, j) => {
        ws.once("open", r);
        ws.once("error", j);
      });
      const queue = [];
      const waiters = [];
      ws.on("message", (raw) => {
        const value = JSON.parse(raw);
        if (waiters.length) waiters.shift()(value);
        else queue.push(value);
      });
      const next = () =>
        queue.length
          ? Promise.resolve(queue.shift())
          : new Promise((r) => waiters.push(r));
      if (token)
        ws.send(JSON.stringify({ type: "authenticate", token, rideId: id }));
      return { ws, next };
    }
    const close = (ws) =>
      new Promise((r) => ws.once("close", (code) => r(code)));
    try {
      const c = await connect();
      assert.equal((await c.next()).trip.ride.version, 1);
      version = 2;
      location = 11;
      const update = await c.next();
      assert.equal(update.trip.ride.version, 2);
      assert.equal(update.trip.ride.driverLocation.latitude, 11);
      const d = await connect("driver", null);
      assert.equal((await d.next()).offers.offers[0].id, rideId);
      const bad = await connect("wrong");
      assert.equal(await close(bad.ws), 4401);
      const stranger = await connect(
        "customer",
        "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      );
      assert.equal(await close(stranger.ws), 4403);
      const malformed = await connect(null);
      const malformedClosed = close(malformed.ws);
      malformed.ws.send("{");
      assert.equal(await malformedClosed, 1008);
      unavailable = true;
      assert.equal((await c.next()).type, "unavailable");
      unavailable = false;
      version = 3;
      let recovered;
      do {
        recovered = await c.next();
      } while (recovered.type !== "snapshot");
      assert.equal(recovered.trip.ride.version, 3);
      const revokedClosed = close(c.ws);
      revoked = true;
      assert.equal(await revokedClosed, 4401);
      revoked = false;
      const idle = await connect(null);
      assert.equal(await close(idle.ws), 4401);
      for (const testUrl of [url, url + "?token=secret"]) {
        await new Promise((resolve, reject) => {
          const ws = new WebSocket(testUrl, {
            origin: testUrl === url ? "https://evil.example" : origin,
          });
          ws.on("unexpected-response", (_, res) => {
            assert.equal(res.statusCode, testUrl === url ? 403 : 400);
            res.resume();
            ws.terminate();
            resolve();
          });
          ws.on("open", () => reject(new Error("Unexpected upgrade")));
          ws.on("error", () => {});
        });
      }
    } finally {
      for (const ws of clients) ws.terminate();
      await app.close();
      await new Promise((r) => source.close(r));
    }
  },
);
