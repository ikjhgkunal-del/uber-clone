import { createDatabasePool } from "@uber-clone/shared/database";
export const pool = createDatabasePool();
export const paymentColumns = `id,ride_id AS "rideId",customer_id AS "customerId",driver_id AS "driverId",amount,currency,fare,pickup_label AS "pickupLabel",destination_label AS "destinationLabel",completed_at AS "completedAt",status,method,failure_code AS "failureCode",version,receipt_number AS "receiptNumber",paid_at AS "paidAt",created_at AS "createdAt",updated_at AS "updatedAt"`;
export const preferenceColumns = `method,scenario,version,updated_at AS "updatedAt"`;
export interface CompletionEvent {
  eventId: string;
  rideId: string;
  type: "ride.completed";
}
export interface PreferenceInput {
  method: "demo_card" | "demo_upi";
  scenario: "success" | "decline";
  version: number;
}
