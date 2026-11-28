import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const password = (
  await readFile(
    new URL("../.local/monitoring/grafana-admin-password", import.meta.url),
    "utf8",
  )
).trim();
const authorization =
  "Basic " + Buffer.from("admin:" + password).toString("base64");
async function json(url, headers = {}) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  assert.equal(
    r.status,
    200,
    "Unexpected HTTP status for " + new URL(url).pathname,
  );
  return r.json();
}
let active = [];
const deadline = Date.now() + 45000;
while (Date.now() < deadline) {
  try {
    const r = await fetch("http://localhost:9090/api/v1/targets", {
      signal: AbortSignal.timeout(2000),
    });
    if (r.ok) {
      active = (await r.json()).data.activeTargets;
      if (active.length === 7 && active.every((t) => t.health === "up")) break;
    }
  } catch {}
  await new Promise((r) => setTimeout(r, 1000));
}
assert.equal(active.length, 7);
for (const target of active)
  assert.equal(target.health, "up", target.labels.job + " scrape failed");
const readiness = await json(
  "http://localhost:9090/api/v1/query?query=" +
    encodeURIComponent("uber_dependency_ready"),
);
assert.equal(readiness.data.result.length, 7);
for (const row of readiness.data.result)
  assert.equal(
    row.value[1],
    "1",
    row.metric.service + " dependencies unavailable",
  );
const queues = await json(
  "http://localhost:9090/api/v1/query?query=" +
    encodeURIComponent("uber_queue_collection_ready"),
);
assert.equal(queues.data.result.length, 3);
for (const row of queues.data.result) assert.equal(row.value[1], "1");
const flags = await json("http://localhost:9090/api/v1/status/flags");
assert.equal(flags.data["web.enable-admin-api"], "false");
assert.equal(flags.data["web.enable-lifecycle"], "false");
const rules = await json("http://localhost:9090/api/v1/rules");
assert.equal(rules.data.groups.flatMap((g) => g.rules).length, 7);
for (const rule of rules.data.groups.flatMap((g) => g.rules))
  assert.equal(rule.health, "ok");
const health = await json("http://localhost:3008/api/health");
assert.equal(health.database, "ok");
const headers = { authorization };
const ds = await json(
  "http://localhost:3008/api/datasources/uid/uber-prometheus",
  headers,
);
assert.equal(ds.type, "prometheus");
assert.equal(ds.url, "http://prometheus:9090");
const dashboard = await json(
  "http://localhost:3008/api/dashboards/uid/uber-platform",
  headers,
);
assert.equal(dashboard.dashboard.panels.length, 15);
assert.equal(dashboard.meta.provisioned, true);
for (const panel of dashboard.dashboard.panels) {
  for (const target of panel.targets) {
    const query = target.expr
      .replaceAll("$__rate_interval", "1m")
      .replaceAll("$service", ".*");
    const result = await json(
      "http://localhost:9090/api/v1/query?query=" + encodeURIComponent(query),
    );
    assert.equal(result.status, "success", panel.title + " query failed");
  }
}
const anonymous = await fetch(
  "http://localhost:3008/api/dashboards/uid/uber-platform",
);
assert.equal(anonymous.status, 401);
for (const path of [
  "/metrics",
  "/api/auth/metrics",
  "/api/users/metrics",
  "/api/drivers/metrics",
  "/api/rides/metrics",
  "/api/payments/metrics",
  "/api/realtime/metrics",
  "/api/notifications/metrics",
]) {
  const r = await fetch("http://localhost:8080" + path);
  assert.equal(r.status, 404, path + " must be blocked");
}
console.log(
  JSON.stringify({
    healthyBackendTargets: active.length,
    dependencyChecks: readiness.data.result.length,
    healthyQueueCollectors: queues.data.result.length,
    alertRules: 7,
    validatedDashboardPanels: 15,
    grafanaAnonymousAccess: "blocked",
    publicMetrics: "blocked",
  }),
);
