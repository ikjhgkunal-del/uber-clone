import { createDatabasePool } from "@uber-clone/shared/database";
import type { Point } from "@uber-clone/shared/geo";
export const pool = createDatabasePool();
export interface Location extends Point {
  label: string;
}
export interface QuoteInput {
  rideType?: string;
  pickup: Location;
  destination: Location;
  passengers: number;
}
export const terminal = ["completed", "cancelled", "no_driver"];
export const rideColumns = `id,customer_id AS "customerId",driver_id AS "driverId",passenger_name AS "passengerName",preferences,driver_snapshot AS driver,pickup,destination,passengers,ride_type AS "rideType",fare,status,version,cancellation_reason AS "cancellationReason",cancelled_by AS "cancelledBy",search_expires_at AS "searchExpiresAt",accepted_at AS "acceptedAt",arrived_at AS "arrivedAt",started_at AS "startedAt",completed_at AS "completedAt",cancelled_at AS "cancelledAt",created_at AS "createdAt",updated_at AS "updatedAt"`;
