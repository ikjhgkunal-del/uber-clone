import { Pool } from "pg";

export function createDatabasePool(
  connectionString = process.env.DATABASE_URL,
): Pool {
  if (!connectionString) {
    throw new Error("DATABASE_URL must be configured");
  }

  const pool = new Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  // pg emits idle-connection failures outside a request promise. Handle them so
  // a database restart does not become an uncaught process-level exception.
  pool.on("error", () => {
    console.error(
      "An idle database connection was lost; the next query will reconnect.",
    );
  });
  return pool;
}
