import { mkdir, writeFile, readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const folder = path.join(root, ".local", "monitoring");
await mkdir(folder, { recursive: true });
for (const name of ["metrics-token", "grafana-admin-password"]) {
  const file = path.join(folder, name);
  try {
    await writeFile(file, randomBytes(32).toString("hex") + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const value = (await readFile(file, "utf8")).trim();
  if (value.length < 32)
    throw new Error("Invalid local monitoring secret: " + name);
}
const command = process.argv[2] ?? "setup";
const args = [
  "compose",
  "-f",
  "docker-compose.yml",
  "-f",
  "docker-compose.monitoring.yml",
];
function docker(extra) {
  const r = spawnSync("docker", [...args, ...extra], {
    cwd: root,
    stdio: "inherit",
    shell: false,
  });
  if (r.error) throw r.error;
  if (r.status !== 0) process.exit(r.status ?? 1);
}
if (command === "up") {
  docker(["up", "-d", "--build"]);
  // Payment's HTTP mode does not require its optional Kafka dependency. Explicit
  // --no-deps starts this profiled service without adding Kafka to the monitoring demo.
  docker(["up", "-d", "--no-deps", "--build", "payment-service"]);
  docker(["exec", "-T", "api-gateway", "nginx", "-t"]);
  docker(["exec", "-T", "api-gateway", "nginx", "-s", "reload"]);
  console.log(
    "Grafana: http://localhost:3008 (username: admin). Read .local/monitoring/grafana-admin-password locally for its password.",
  );
  console.log("Prometheus: http://localhost:9090. Monitoring is local-only.");
} else if (command === "stop") docker(["stop", "prometheus", "grafana"]);
else if (command === "status") docker(["ps"]);
else if (command === "test-rules") {
  docker([
    "run",
    "--rm",
    "--no-deps",
    "--entrypoint",
    "/bin/promtool",
    "prometheus",
    "check",
    "config",
    "/etc/prometheus/prometheus.yml",
  ]);
  docker([
    "run",
    "--rm",
    "--no-deps",
    "--workdir",
    "/etc/prometheus",
    "--entrypoint",
    "/bin/promtool",
    "prometheus",
    "test",
    "rules",
    "alerts.test.yml",
  ]);
} else if (command !== "setup")
  throw new Error("Use setup, up, stop, status or test-rules");
else
  console.log(
    "Local monitoring credentials prepared in .local/monitoring. Existing credentials were preserved; no secret values printed.",
  );
