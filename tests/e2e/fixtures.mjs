import { randomUUID, randomBytes, scryptSync } from "node:crypto";
import pg from "pg";
import { createClient } from "redis";

export const base = process.env.E2E_BASE_URL || "http://localhost:8080";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname))
  throw new Error("End-to-end fixtures require a local application");

export async function fixtures(recoverIds = []) {
  const url = new URL(process.env.DATABASE_URL);
  if (url.hostname === "postgres") url.hostname = "127.0.0.1";
  if (!["localhost", "127.0.0.1"].includes(url.hostname))
    throw new Error("End-to-end fixtures require a local database");
  const pool = new pg.Pool({ connectionString: url.toString() });
  const redisUrl = new URL(process.env.REDIS_URL || "redis://127.0.0.1:6379");
  if (redisUrl.hostname === "redis") redisUrl.hostname = "127.0.0.1";
  if (!["localhost", "127.0.0.1"].includes(redisUrl.hostname))
    throw new Error("Local Redis required");
  const redis = createClient({ url: redisUrl.toString() });
  redis.on("error", () => {});
  await redis.connect();
  const ids = [];
  for (const id of recoverIds) {
    const row = await pool.query(
      "SELECT id FROM auth.users WHERE id=$1 AND email=$2",
      [id, `journey-test-${id}@example.test`],
    );
    if (row.rowCount) ids.push(id);
  }
  async function account(role) {
    const id = randomUUID(),
      email = `journey-test-${id}@example.test`,
      password = randomBytes(24).toString("hex");
    const salt = randomBytes(16).toString("hex");
    await pool.query(
      "INSERT INTO auth.users(id,email,password_hash,role,display_name,email_verified) VALUES($1,$2,$3,$4,$5,true)",
      [
        id,
        email,
        salt + ":" + scryptSync(password, salt, 64).toString("hex"),
        role,
        "Journey " + role,
      ],
    );
    ids.push(id);
    return { id, email, password };
  }
  async function cleanup() {
    // Delete only this run's UUIDs. Cascades remove service-owned child records.
    try {
      await pool.query(
        "DELETE FROM auth.sessions WHERE user_id=ANY($1::uuid[])",
        [ids],
      );
      await pool.query(
        "DELETE FROM drivers.driver_profiles WHERE user_id=ANY($1::uuid[])",
        [ids],
      );
      for (const id of ids) await redis.del("drivers:online:" + id);
      await pool.query(
        "DELETE FROM rides.rides WHERE customer_id=ANY($1::uuid[])",
        [ids],
      );
      await pool.query(
        "DELETE FROM rides.quotes WHERE customer_id=ANY($1::uuid[])",
        [ids],
      );
      await pool.query(
        "DELETE FROM payments.payments WHERE customer_id=ANY($1::uuid[])",
        [ids],
      );
      await pool.query(
        "DELETE FROM payments.preferences WHERE user_id=ANY($1::uuid[])",
        [ids],
      );
      await pool.query(
        "DELETE FROM users.customer_profiles WHERE user_id=ANY($1::uuid[])",
        [ids],
      );
      await pool.query("DELETE FROM auth.users WHERE id=ANY($1::uuid[])", [
        ids,
      ]);
      // Allow an already-running delivery request to finish before its messages are removed.
      await new Promise((r) => setTimeout(r, 1000));
      await pool.query(
        "DELETE FROM notifications.messages WHERE user_id=ANY($1::uuid[])",
        [ids],
      );
      await pool.query(
        "DELETE FROM notifications.preferences WHERE user_id=ANY($1::uuid[])",
        [ids],
      );
    } finally {
      await redis.quit();
      await pool.end();
    }
  }
  return { account, cleanup };
}

export async function request(
  user,
  path,
  body,
  method = body ? "POST" : "GET",
  extra = {},
) {
  const response = await fetch(base + "/api" + path, {
    method,
    headers: {
      "content-type": "application/json",
      "x-requested-with": "uber-clone",
      origin: base,
      ...(user?.token ? { authorization: "Bearer " + user.token } : {}),
      ...extra,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(`${method} ${path}: ${response.status} ${data.message}`);
  return data;
}
export async function login(user) {
  Object.assign(
    user,
    await request(null, "/auth/login", {
      email: user.email,
      password: user.password,
    }),
  );
  return user;
}
export async function eventually(read, accept, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await read();
    if (accept(value)) return value;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Timed out waiting for " + label);
}
export async function prepareDriver(user, point) {
  const { profile } = await request(user, "/drivers/me");
  await request(
    user,
    "/drivers/me",
    {
      name: "Journey Driver",
      phone: "+919876543210",
      licenseNumber: "DEMO12345",
      licenseExpires: "2099-12-31",
      version: profile.version,
    },
    "PUT",
  );
  await request(user, "/drivers/me/vehicles", {
    make: "Toyota",
    model: "Camry",
    color: "Black",
    plate: randomBytes(6).toString("hex"),
    year: 2024,
    seats: 4,
  });
  await request(
    user,
    "/drivers/me/availability",
    { online: true, latitude: point.latitude, longitude: point.longitude },
    "PUT",
  );
}
