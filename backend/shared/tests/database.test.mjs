import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import pg from "pg";
import { createDatabasePool } from "../dist/database.js";

test("an interrupted idle database connection is handled and the next query reconnects", async (t) => {
  const url = new URL(process.env.DATABASE_URL);
  if (url.hostname === "postgres") url.hostname = "127.0.0.1";
  if (!["localhost", "127.0.0.1"].includes(url.hostname))
    throw new Error("Recovery tests require local PostgreSQL");
  const pool = createDatabasePool(url.toString());
  const admin = new pg.Pool({ connectionString: url.toString() });
  const messages = [];
  t.mock.method(console, "error", (...args) => messages.push(args.join(" ")));
  try {
    const first = (await pool.query("SELECT pg_backend_pid() AS id")).rows[0]
      .id;
    const lost = once(pool, "error", { signal: AbortSignal.timeout(5000) });
    // Terminate only this test pool's idle backend, never a service connection.
    assert.equal(
      (
        await admin.query("SELECT pg_terminate_backend($1) AS terminated", [
          first,
        ])
      ).rows[0].terminated,
      true,
    );
    await lost;
    const next = (await pool.query("SELECT pg_backend_pid() AS id")).rows[0].id;
    assert.notEqual(next, first);
    assert.equal(messages.length, 1);
    assert.ok(!messages.join("").includes(url.toString()));
    assert.equal((await pool.query("SELECT 1 AS ready")).rows[0].ready, 1);
  } finally {
    await pool.end();
    await admin.end();
  }
});
