import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import Fastify from "fastify";
import { instrumentApp } from "../dist/metrics.js";
test("private, bounded HTTP metrics with isolated registries and recoverable queue probes", async () => {
  const folder = await mkdtemp(join(tmpdir(), "uber-metrics-"));
  const file = join(folder, "token");
  const token = randomBytes(32).toString("hex");
  await writeFile(file, token);
  const previous = process.env.METRICS_TOKEN_FILE;
  process.env.METRICS_TOKEN_FILE = file;
  let broken = false;
  const app = Fastify();
  const metrics = instrumentApp(app, "test-service", {
    pool: { totalCount: 3, idleCount: 2, waitingCount: 1 },
    readiness: async () => {
      if (broken) throw new Error("Dependency unavailable");
    },
    queues: async () => {
      if (broken) throw new Error("Queues unavailable");
      return [
        { queue: "test_delivery", pending: 4, oldestSeconds: 180, failed: 1 },
      ];
    },
  });
  app.get("/rides/:id", async () => ({ ok: true }));
  app.get("/failure", async () => {
    throw new Error("simulated");
  });
  app.get("/health", async () => ({ ok: true }));
  const other = Fastify();
  instrumentApp(other, "other-service");
  try {
    assert.equal((await app.inject("/metrics")).statusCode, 401);
    assert.equal(
      (
        await app.inject({
          url: "/metrics",
          headers: { authorization: "Bearer wrong" },
        })
      ).statusCode,
      401,
    );
    const secretId = randomUUID(),
      email = "private-metric-test@example.test";
    await app.inject({
      url: "/rides/" + secretId + "?token=" + token + "&email=" + email,
      headers: { authorization: "Bearer " + token },
    });
    await app.inject("/failure");
    await app.inject("/health");
    for (let i = 0; i < 20; i++) await app.inject("/unknown/" + randomUUID());
    const scrape = () =>
      app.inject({
        url: "/metrics",
        headers: { authorization: "Bearer " + token },
      });
    let response = await scrape();
    assert.equal(response.statusCode, 200);
    assert.match(response.headers["content-type"], /^text\/plain/);
    assert.equal(response.headers["cache-control"], "no-store");
    for (const privateValue of [token, secretId, email])
      assert.ok(!response.body.includes(privateValue));
    assert.match(
      response.body,
      /uber_http_requests_total\{[^\n]*route="\/rides\/:id"[^\n]*\} 1/,
    );
    assert.match(
      response.body,
      /uber_http_requests_total\{[^\n]*route="unmatched"[^\n]*\} 20/,
    );
    assert.match(
      response.body,
      /uber_http_requests_total\{[^\n]*status_code="500"[^\n]*\} 1/,
    );
    assert.ok(!response.body.includes('route="/metrics"'));
    assert.ok(!response.body.includes('route="/health"'));
    assert.match(
      response.body,
      /uber_db_pool_connections\{[^\n]*state="waiting"[^\n]*\} 1/,
    );
    assert.match(response.body, /uber_dependency_ready\{[^\n]*\} 1/);
    assert.match(
      response.body,
      /uber_delivery_pending\{[^\n]*queue="test_delivery"[^\n]*\} 4/,
    );
    assert.match(response.body, /uber_delivery_oldest_seconds\{[^\n]*\} 180/);
    assert.match(response.body, /uber_delivery_failed\{[^\n]*\} 1/);
    const isolated = await other.inject({
      url: "/metrics",
      headers: { authorization: "Bearer " + token },
    });
    assert.ok(!isolated.body.includes('service="test-service"'));
    assert.ok(!isolated.body.includes('route="/rides/:id"'));
    broken = true;
    response = await scrape();
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /uber_dependency_ready\{[^\n]*\} 0/);
    assert.match(response.body, /uber_queue_collection_ready\{[^\n]*\} 0/);
    assert.ok(!response.body.includes('queue="test_delivery"'));
    broken = false;
    response = await scrape();
    assert.match(response.body, /uber_queue_collection_ready\{[^\n]*\} 1/);
    const families = await metrics.registry.getMetricsAsJSON();
    assert.ok(
      families.some((f) => f.name === "uber_http_request_duration_seconds"),
    );
  } finally {
    await app.close();
    await other.close();
    if (previous === undefined) delete process.env.METRICS_TOKEN_FILE;
    else process.env.METRICS_TOKEN_FILE = previous;
    assert.ok(folder.startsWith(join(tmpdir(), "uber-metrics-")));
    await rm(folder, { recursive: true, force: true });
  }
});
test("metrics are unavailable when monitoring is not configured", async () => {
  const previous = process.env.METRICS_TOKEN_FILE;
  delete process.env.METRICS_TOKEN_FILE;
  const app = Fastify();
  instrumentApp(app, "disabled-service");
  try {
    assert.equal((await app.inject("/metrics")).statusCode, 404);
  } finally {
    await app.close();
    if (previous !== undefined) process.env.METRICS_TOKEN_FILE = previous;
  }
});
