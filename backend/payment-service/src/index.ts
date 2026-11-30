import { startPaymentPublisher } from "./payment.publisher.js";
import { kafkaEnabled } from "@uber-clone/shared/kafka";
import { queueSamples } from "@uber-clone/shared/metrics";
import { notificationSourceRoutes } from "./notification.routes.js";
import { createServiceApp } from "@uber-clone/shared/http";
import { runMigrations } from "@uber-clone/shared/migrate";
import { pool } from "./payment.model.js";
import { paymentRoutes, paymentInternalRoutes } from "./payment.routes.js";
import { startConsumer } from "./payment.events.js";
export async function buildApp() {
  const app = await createServiceApp(
    "payment-service",
    pool,
    async () => {
      await pool.query("SELECT 1 FROM payments.payments LIMIT 1");
      if (
        !process.env.INTERNAL_SERVICE_TOKEN ||
        process.env.INTERNAL_SERVICE_TOKEN.length < 32
      )
        throw new Error("Internal token required");
    },
    () =>
      queueSamples(pool, {
        payment_notifications: kafkaEnabled()
          ? "SELECT count(*) AS pending, coalesce(extract(epoch FROM now()-min(created_at)),0) AS oldest_seconds FROM payments.attempts WHERE published_at IS NULL"
          : "SELECT count(*) AS pending, coalesce(extract(epoch FROM now()-min(created_at)),0) AS oldest_seconds FROM payments.attempts WHERE notification_delivered_at IS NULL",
      }),
  );
  await app.register(paymentInternalRoutes);
  await app.register(paymentRoutes);
  await app.register(notificationSourceRoutes);
  return app;
}
if (process.env.SERVICE_TEST_MODE !== "true") {
  await runMigrations(pool, "payments");
  const app = await buildApp();
  const stop = startConsumer(app.log);
  const stopPublisher = startPaymentPublisher(app.log);
  app.addHook("onClose", async () => {
    await Promise.all([stop(), stopPublisher()]);
    await pool.end();
  });
  await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 3005) });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      void app.close();
    });
}
