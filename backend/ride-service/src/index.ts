import { notificationSourceRoutes } from "./notification.routes.js";
import { startPaymentDelivery } from "./payment.client.js";
import { loadTariff } from "./fare.service.js";
import { billingRoutes } from "./billing.routes.js";
import { createServiceApp } from "@uber-clone/shared/http";
import { runMigrations } from "@uber-clone/shared/migrate";
import { pool } from "./ride.model.js";
import { rideRoutes } from "./ride.routes.js";
import { startWorker } from "./matching.service.js";
export async function buildApp() {
  loadTariff();
  const app = await createServiceApp("ride-service", pool, async () => {
    await pool.query("SELECT 1 FROM rides.rides LIMIT 1");
    if (
      !process.env.INTERNAL_SERVICE_TOKEN ||
      process.env.INTERNAL_SERVICE_TOKEN.length < 32
    )
      throw new Error("Internal service token required");
  });
  await app.register(billingRoutes);
  await app.register(rideRoutes);
  await app.register(notificationSourceRoutes);
  return app;
}
if (process.env.SERVICE_TEST_MODE !== "true") {
  await runMigrations(pool, "rides");
  const app = await buildApp();
  const stop = startWorker(app.log);
  const stopPayments = startPaymentDelivery(app.log);
  app.addHook("onClose", async () => {
    await Promise.all([stop(), stopPayments()]);
    await pool.end();
  });
  await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 3004) });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      void app.close();
    });
}
