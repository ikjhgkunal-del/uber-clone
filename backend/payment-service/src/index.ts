import { notificationSourceRoutes } from "./notification.routes.js";
import { createServiceApp } from "@uber-clone/shared/http";
import { runMigrations } from "@uber-clone/shared/migrate";
import { pool } from "./payment.model.js";
import { paymentRoutes, paymentInternalRoutes } from "./payment.routes.js";
import { startConsumer } from "./payment.events.js";
export async function buildApp() {
  const app = await createServiceApp("payment-service", pool, async () => {
    await pool.query("SELECT 1 FROM payments.payments LIMIT 1");
    if (
      !process.env.INTERNAL_SERVICE_TOKEN ||
      process.env.INTERNAL_SERVICE_TOKEN.length < 32
    )
      throw new Error("Internal token required");
  });
  await app.register(paymentInternalRoutes);
  await app.register(paymentRoutes);
  await app.register(notificationSourceRoutes);
  return app;
}
if (process.env.SERVICE_TEST_MODE !== "true") {
  await runMigrations(pool, "payments");
  const app = await buildApp();
  const stop = startConsumer(app.log);
  app.addHook("onClose", async () => {
    await stop();
    await pool.end();
  });
  await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 3005) });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      void app.close();
    });
}
