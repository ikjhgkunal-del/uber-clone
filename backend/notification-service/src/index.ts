import { startNotificationConsumer } from "./notification.events.js";
import { queueSamples } from "@uber-clone/shared/metrics";
import { createServiceApp } from "@uber-clone/shared/http";
import { runMigrations } from "@uber-clone/shared/migrate";
import { pool } from "./notification.service.js";
import { notificationRoutes } from "./notification.routes.js";
import { startWorker } from "./notification.handler.js";
export async function buildApp() {
  const app = await createServiceApp(
    "notification-service",
    pool,
    async () => {
      await pool.query("SELECT 1 FROM notifications.messages LIMIT 1");
      if (
        !process.env.INTERNAL_SERVICE_TOKEN ||
        process.env.INTERNAL_SERVICE_TOKEN.length < 32
      )
        throw new Error("Internal token required");
    },
    () =>
      queueSamples(pool, {
        notification_email:
          "SELECT count(*) FILTER(WHERE status='pending') AS pending,coalesce(extract(epoch FROM now()-min(next_attempt_at) FILTER(WHERE status='pending')),0) AS oldest_seconds,count(*) FILTER(WHERE status='failed') AS failed FROM notifications.email_jobs",
      }),
  );
  await app.register(notificationRoutes);
  return app;
}
if (process.env.SERVICE_TEST_MODE !== "true") {
  await runMigrations(pool, "notifications");
  const app = await buildApp();
  const stop = startWorker(app.log);
  const stopConsumer = startNotificationConsumer(app.log);
  app.addHook("onClose", async () => {
    await Promise.all([stop(), stopConsumer()]);
    await pool.end();
  });
  await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 3007) });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      void app.close();
    });
}
