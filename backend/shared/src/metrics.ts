import { readFileSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import {
  Registry,
  Counter,
  Gauge,
  Histogram,
  collectDefaultMetrics,
} from "@prometheus-io/client";
export interface OperationalSample {
  queue: string;
  pending: number;
  oldestSeconds: number;
  failed?: number;
}
interface Options {
  pool?: Pool;
  readiness?: () => Promise<unknown>;
  queues?: () => Promise<OperationalSample[]>;
}
export function instrumentApp(
  app: FastifyInstance,
  service: string,
  options: Options = {},
) {
  const registry = new Registry();
  registry.setDefaultLabels({ service });
  collectDefaultMetrics({
    register: registry,
    prefix: "uber_",
    eventLoopMonitoringPrecision: 20,
  });
  const requests = new Counter({
    name: "uber_http_requests_total",
    help: "Completed HTTP requests excluding health and metrics",
    labelNames: ["method", "route", "status_code"],
    registers: [registry],
  });
  const latency = new Histogram({
    name: "uber_http_request_duration_seconds",
    help: "HTTP response duration in seconds",
    labelNames: ["method", "route"],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });
  const health = new Gauge({
    name: "uber_dependency_ready",
    help: "Dependency readiness checked during scrape (1 ready, 0 unavailable)",
    registers: [registry],
    async collect() {
      try {
        await options.readiness?.();
        this.set(1);
      } catch {
        this.set(0);
      }
    },
  });
  void health;
  if (options.pool) {
    const pool = options.pool;
    new Gauge({
      name: "uber_db_pool_connections",
      help: "Database pool connections by state",
      labelNames: ["state"],
      registers: [registry],
      collect() {
        this.set({ state: "total" }, pool.totalCount);
        this.set({ state: "idle" }, pool.idleCount);
        this.set({ state: "waiting" }, pool.waitingCount);
      },
    });
  }
  let refreshQueues: () => Promise<void> = async () => {};
  if (options.queues) {
    const pending = new Gauge({
      name: "uber_delivery_pending",
      help: "Durable work items waiting for delivery",
      labelNames: ["queue"],
      registers: [registry],
    });
    const oldest = new Gauge({
      name: "uber_delivery_oldest_seconds",
      help: "Age in seconds of oldest pending durable work",
      labelNames: ["queue"],
      registers: [registry],
    });
    const failed = new Gauge({
      name: "uber_delivery_failed",
      help: "Terminal delivery failures requiring review",
      labelNames: ["queue"],
      registers: [registry],
    });
    const collectionReady = new Gauge({
      name: "uber_queue_collection_ready",
      help: "Queue metrics collection succeeded (1) or failed (0)",
      registers: [registry],
    });
    refreshQueues = async () => {
      pending.reset();
      oldest.reset();
      failed.reset();
      try {
        for (const row of await options.queues!()) {
          pending.set({ queue: row.queue }, Number(row.pending));
          oldest.set(
            { queue: row.queue },
            Math.max(0, Number(row.oldestSeconds)),
          );
          failed.set({ queue: row.queue }, Number(row.failed ?? 0));
        }
        collectionReady.set(1);
      } catch {
        collectionReady.set(0);
      }
    };
  }
  const started = new WeakMap<FastifyRequest, bigint>();
  app.addHook("onRequest", async (request) => {
    started.set(request, process.hrtime.bigint());
  });
  app.addHook("onResponse", async (request, reply) => {
    const path = request.routeOptions.url;
    if (["/health", "/ready", "/metrics", "/ws"].includes(path ?? "")) return;
    // Unknown paths and unsupported methods share bounded labels, never raw URLs.
    const route = path && !path.includes("*") ? path : "unmatched";
    const method = [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
      "HEAD",
    ].includes(request.method)
      ? request.method
      : "OTHER";
    requests.inc({ method, route, status_code: String(reply.statusCode) });
    const begin = started.get(request);
    if (begin)
      latency.observe(
        { method, route },
        Number(process.hrtime.bigint() - begin) / 1e9,
      );
  });
  let expected = "";
  if (process.env.METRICS_TOKEN_FILE) {
    expected = readFileSync(process.env.METRICS_TOKEN_FILE, "utf8").trim();
    if (expected.length < 32)
      throw new Error("Monitoring token must contain at least 32 characters");
  }
  app.get(
    "/metrics",
    { config: { rateLimit: false } },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      if (!expected) return reply.code(404).send({ message: "Not found." });
      const supplied = request.headers.authorization;
      if (
        typeof supplied !== "string" ||
        supplied.length > 512 ||
        !supplied.startsWith("Bearer ") ||
        !timingSafeEqual(
          createHash("sha256").update(supplied.slice(7)).digest(),
          createHash("sha256").update(expected).digest(),
        )
      )
        return reply
          .code(401)
          .send({ message: "Monitoring authentication required." });
      await refreshQueues();
      return reply.type(registry.contentType).send(await registry.metrics());
    },
  );
  app.addHook("onClose", async () => {
    registry.clear();
  });
  return {
    registry,
    gauge: (name: string, help: string, collect: () => number) =>
      new Gauge({
        name,
        help,
        registers: [registry],
        collect() {
          this.set(collect());
        },
      }),
  };
}
export async function queueSamples(
  pool: Pool,
  queries: Record<string, string>,
): Promise<OperationalSample[]> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN READ ONLY");
    await c.query("SET LOCAL statement_timeout='1500ms'");
    const rows: OperationalSample[] = [];
    for (const [queue, text] of Object.entries(queries)) {
      const result = await c.query(text);
      const row = result.rows[0];
      rows.push({
        queue,
        pending: Number(row.pending ?? 0),
        oldestSeconds: Number(row.oldest_seconds ?? 0),
        failed: Number(row.failed ?? 0),
      });
    }
    await c.query("COMMIT");
    return rows;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
