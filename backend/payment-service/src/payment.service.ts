import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type { Principal } from "@uber-clone/shared/http";
import { internalRequest } from "@uber-clone/shared/internal";
import { ServiceError } from "@uber-clone/shared/errors";
import {
  pool,
  paymentColumns,
  preferenceColumns,
  type CompletionEvent,
  type PreferenceInput,
} from "./payment.model.js";
export async function transaction<T>(work: (c: PoolClient) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const value = await work(c);
    await c.query("COMMIT");
    return value;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function ensurePreferences(id: string, c?: PoolClient) {
  await (c ?? pool).query(
    "INSERT INTO payments.preferences(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING",
    [id],
  );
}
export async function preferences(id: string, c?: PoolClient) {
  await ensurePreferences(id, c);
  return (
    await (c ?? pool).query(
      `SELECT ${preferenceColumns} FROM payments.preferences WHERE user_id=$1`,
      [id],
    )
  ).rows[0];
}
export async function updatePreferences(id: string, data: PreferenceInput) {
  await ensurePreferences(id);
  const r = await pool.query(
    `UPDATE payments.preferences SET method=$1,scenario=$2,version=version+1,updated_at=now() WHERE user_id=$3 AND version=$4 RETURNING ${preferenceColumns}`,
    [data.method, data.scenario, id, data.version],
  );
  if (!r.rowCount)
    throw new ServiceError(
      "Payment settings changed in another tab. Reload before saving.",
      409,
    );
  return r.rows[0];
}
export async function billing(rideId: string) {
  const result = await internalRequest(
    process.env.RIDE_SERVICE_URL ?? "http://ride-service:3004",
    "/internal/billing/" + rideId,
  );
  const b = result.billing;
  if (
    !b ||
    b.status !== "completed" ||
    !b.driverId ||
    !b.customerId ||
    !Number.isSafeInteger(b.fare?.total) ||
    b.fare.total <= 0 ||
    b.fare.currency !== "INR"
  )
    throw new ServiceError("This ride is not ready for payment.", 409);
  return b;
}
async function attempt(c: PoolClient, payment: any, key: string) {
  const previous = (
    await c.query(
      "SELECT id FROM payments.attempts WHERE payment_id=$1 AND idempotency_key=$2",
      [payment.id, key],
    )
  ).rowCount;
  if (previous || payment.status === "succeeded") return payment;
  const settings = await preferences(payment.customerId, c);
  const number =
    Number(
      (
        await c.query(
          "SELECT count(*) FROM payments.attempts WHERE payment_id=$1",
          [payment.id],
        )
      ).rows[0].count,
    ) + 1;
  const outcome = settings.scenario === "decline" ? "failed" : "succeeded",
    code = outcome === "failed" ? "DEMO_DECLINED" : null;
  await c.query(
    "INSERT INTO payments.attempts(payment_id,idempotency_key,attempt_number,method,scenario,outcome,failure_code) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [
      payment.id,
      key,
      number,
      settings.method,
      settings.scenario,
      outcome,
      code,
    ],
  );
  return (
    await c.query(
      `UPDATE payments.payments SET status=$1,method=$2,failure_code=$3,version=version+1,paid_at=CASE WHEN $1::varchar='succeeded' THEN now() ELSE NULL END,updated_at=now() WHERE id=$4 RETURNING ${paymentColumns}`,
      [outcome, settings.method, code, payment.id],
    )
  ).rows[0];
}
export async function processCompletion(event: CompletionEvent) {
  const previous = (
    await pool.query(
      "SELECT ride_id,payment_id FROM payments.inbox WHERE event_id=$1",
      [event.eventId],
    )
  ).rows[0];
  if (previous) {
    if (previous.ride_id !== event.rideId)
      throw new ServiceError(
        "Event identity conflicts with a processed ride.",
        409,
      );
    return (
      await pool.query(
        `SELECT ${paymentColumns} FROM payments.payments WHERE id=$1`,
        [previous.payment_id],
      )
    ).rows[0];
  }
  const source = await billing(event.rideId);
  if (source.eventId !== event.eventId)
    throw new ServiceError("Completion event does not match the ride.", 409);
  return transaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      "payment-" + event.rideId,
    ]);
    const replay = (
      await c.query(
        "SELECT ride_id,payment_id FROM payments.inbox WHERE event_id=$1",
        [event.eventId],
      )
    ).rows[0];
    if (replay) {
      if (replay.ride_id !== event.rideId)
        throw new ServiceError(
          "Event identity conflicts with a processed ride.",
          409,
        );
      return (
        await c.query(
          `SELECT ${paymentColumns} FROM payments.payments WHERE id=$1`,
          [replay.payment_id],
        )
      ).rows[0];
    }
    await c.query(
      `INSERT INTO payments.payments(ride_id,customer_id,driver_id,amount,currency,fare,pickup_label,destination_label,completed_at,receipt_number) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(ride_id) DO NOTHING`,
      [
        event.rideId,
        source.customerId,
        source.driverId,
        source.fare.total,
        source.fare.currency,
        JSON.stringify(source.fare),
        source.pickup.label,
        source.destination.label,
        source.completedAt,
        "SIM-" + randomUUID().toUpperCase(),
      ],
    );
    let payment = (
      await c.query(
        `SELECT ${paymentColumns} FROM payments.payments WHERE ride_id=$1 FOR UPDATE`,
        [event.rideId],
      )
    ).rows[0];
    // Only initial delivery initiates automatic collection. Duplicate transports never retry a decline.
    if (payment.status === "pending")
      payment = await attempt(c, payment, event.eventId);
    await c.query(
      "INSERT INTO payments.inbox(event_id,ride_id,payment_id) VALUES($1,$2,$3)",
      [event.eventId, event.rideId, payment.id],
    );
    return payment;
  });
}
export async function owned(user: Principal, id: string, c?: PoolClient) {
  const row = (
    await (c ?? pool).query(
      `SELECT ${paymentColumns} FROM payments.payments WHERE id=$1 AND ${user.role === "customer" ? "customer_id" : "driver_id"}=$2${c ? " FOR UPDATE" : ""}`,
      [id, user.id],
    )
  ).rows[0];
  if (!row) throw new ServiceError("Payment not found.", 404);
  return row;
}
export function view(payment: any, role: string) {
  const { customerId, driverId, failureCode, ...publicData } = payment;
  return { ...publicData, ...(role === "customer" ? { failureCode } : {}) };
}
export async function forRide(user: Principal, id: string) {
  const row = (
    await pool.query(
      `SELECT ${paymentColumns} FROM payments.payments WHERE ride_id=$1 AND ${user.role === "customer" ? "customer_id" : "driver_id"}=$2`,
      [id, user.id],
    )
  ).rows[0];
  if (row) return { payment: view(row, user.role), processing: false };
  const source = await billing(id);
  if (
    (user.role === "customer" ? source.customerId : source.driverId) !== user.id
  )
    throw new ServiceError("Payment not found.", 404);
  return { payment: null, processing: true };
}
export async function retry(
  user: Principal,
  id: string,
  key: string,
  version: number,
) {
  if (user.role !== "customer")
    throw new ServiceError("Only the passenger can retry collection.", 403);
  if (!user.emailVerified)
    throw new ServiceError("Verify your email before retrying a payment.", 403);
  return transaction(async (c) => {
    const payment = await owned(user, id, c);
    const duplicate = (
      await c.query(
        "SELECT 1 FROM payments.attempts WHERE payment_id=$1 AND idempotency_key=$2",
        [id, key],
      )
    ).rowCount;
    if (duplicate || payment.status === "succeeded") return payment;
    if (payment.version !== version)
      throw new ServiceError(
        "Payment status changed. Refresh before retrying.",
        409,
      );
    return attempt(c, payment, key);
  });
}
export async function receipt(user: Principal, id: string) {
  if (user.role !== "customer")
    throw new ServiceError("Receipts are available to the passenger.", 403);
  const payment = await owned(user, id);
  if (payment.status !== "succeeded")
    throw new ServiceError(
      "A receipt is available after a successful simulated payment.",
      409,
    );
  return {
    ...view(payment, user.role),
    simulated: true,
    merchant: "Uber Clone · independent ride simulator",
    notice:
      "Simulation receipt. No real money was collected. This is not a tax invoice.",
  };
}
export async function history(user: Principal, cursor?: string) {
  const owner = user.role === "customer" ? "customer_id" : "driver_id";
  let before: any = null;
  if (cursor) {
    before = (
      await pool.query(
        `SELECT created_at,id FROM payments.payments WHERE id=$1 AND ${owner}=$2`,
        [cursor, user.id],
      )
    ).rows[0];
    if (!before) throw new ServiceError("Payment cursor not found.", 400);
  }
  const rows = (
    await pool.query(
      `SELECT ${paymentColumns} FROM payments.payments WHERE ${owner}=$1 ${before ? "AND (created_at,id)<($2::timestamptz,$3::uuid)" : ""} ORDER BY created_at DESC,id DESC LIMIT 21`,
      [user.id, ...(before ? [before.created_at, before.id] : [])],
    )
  ).rows;
  return {
    payments: rows.slice(0, 20).map((p) => view(p, user.role)),
    nextCursor: rows.length > 20 ? rows[19].id : null,
  };
}
