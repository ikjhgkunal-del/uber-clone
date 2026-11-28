import { internalRequest } from "@uber-clone/shared/internal";
import type { Point } from "@uber-clone/shared/geo";
const base = () =>
  process.env.DRIVER_SERVICE_URL ?? "http://driver-service:3003";
export const candidates = (point: Point, seats: number) =>
  internalRequest(base(), "/internal/candidates", "POST", {
    latitude: point.latitude,
    longitude: point.longitude,
    seats,
  });
export const driverSnapshot = (id: string) =>
  internalRequest(base(), "/internal/drivers/" + id);
export const reserveDriver = (id: string, rideId: string) =>
  internalRequest(base(), "/internal/drivers/" + id + "/reservation", "PUT", {
    rideId,
  });
export const releaseDriver = (id: string, rideId: string) =>
  internalRequest(base(), "/internal/drivers/" + id + "/release", "POST", {
    rideId,
  });
export const reservations = () =>
  internalRequest(base(), "/internal/reservations");
export const moveDriver = (id: string, rideId: string, point: Point) =>
  internalRequest(base(), "/internal/drivers/" + id + "/location", "PUT", {
    ...point,
    rideId,
  });
