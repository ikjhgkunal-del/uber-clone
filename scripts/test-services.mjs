import { spawnSync } from "node:child_process";

// Separate processes keep tests which change service configuration isolated.
const suites = [
  "backend/auth-service/tests/auth.integration.mjs",
  "tests/e2e/auth.gateway.mjs",
  "backend/user-service/tests/user.integration.mjs",
  "backend/driver-service/tests/driver.integration.mjs",
  "backend/ride-service/tests/fare.test.mjs",
  "backend/ride-service/tests/routing.test.mjs",
  "backend/ride-service/tests/ride.integration.mjs",
  "backend/payment-service/tests/payment.integration.mjs",
  "backend/realtime-service/tests/realtime.integration.mjs",
  "backend/notification-service/tests/notification.integration.mjs",
  "backend/shared/tests/metrics.test.mjs",
  "backend/shared/tests/database.test.mjs",
  "tests/e2e/journey.gateway.mjs",
];
for (const suite of suites) {
  console.log("\nChecking " + suite);
  const result = spawnSync(
    process.execPath,
    [
      "--env-file=.env",
      ...(suite.endsWith("gateway.mjs") ? [] : ["--test"]),
      suite,
    ],
    {
      stdio: "inherit",
      timeout: 180000,
      env: { ...process.env, ROUTING_PROVIDER: "demo" },
    },
  );
  if (result.error || result.status !== 0) process.exit(result.status || 1);
}
