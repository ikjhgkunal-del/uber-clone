import { distanceKm } from "@uber-clone/shared/geo";
import { ServiceError } from "@uber-clone/shared/errors";
import type { QuoteInput } from "./ride.model.js";

export interface RoadRoute {
  source: "google";
  distanceMeters: number;
  durationSeconds: number;
  encodedPolyline: string;
}
export function validateTrip(data: QuoteInput) {
  const direct = distanceKm(data.pickup, data.destination);
  if (!Number.isFinite(direct) || direct < 0.2 || direct > 100)
    throw new ServiceError(
      "Choose locations between 0.2 and 100 km apart for this simulator.",
      400,
    );
}
export function routingProvider() {
  const mode = process.env.ROUTING_PROVIDER || "auto";
  if (!["auto", "demo", "google"].includes(mode))
    throw new Error("Invalid ROUTING_PROVIDER");
  if (mode === "google" && !process.env.GOOGLE_ROUTES_API_KEY?.trim())
    throw new Error(
      "GOOGLE_ROUTES_API_KEY is required for Google road routing",
    );
  return mode === "demo" ||
    (mode === "auto" && !process.env.GOOGLE_ROUTES_API_KEY?.trim())
    ? "demo"
    : "google";
}
export async function roadRoute(
  data: QuoteInput,
  fetcher: typeof fetch = fetch,
): Promise<RoadRoute | null> {
  validateTrip(data);
  if (routingProvider() === "demo") return null;
  const waypoint = (p: QuoteInput["pickup"]) => ({
    location: { latLng: { latitude: p.latitude, longitude: p.longitude } },
  });
  let response: Response;
  try {
    response = await fetcher(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": process.env.GOOGLE_ROUTES_API_KEY!.trim(),
          "X-Goog-FieldMask":
            "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
        },
        body: JSON.stringify({
          origin: waypoint(data.pickup),
          destination: waypoint(data.destination),
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_UNAWARE",
          computeAlternativeRoutes: false,
          polylineQuality: "OVERVIEW",
          polylineEncoding: "ENCODED_POLYLINE",
          units: "METRIC",
        }),
        signal: AbortSignal.timeout(6000),
      },
    );
  } catch {
    throw new ServiceError(
      "Road routing is temporarily unavailable. Please try again.",
      503,
    );
  }
  // Never expose provider bodies, credentials or raw authorization errors to clients/logs.
  if (!response.ok)
    throw new ServiceError(
      "Road routing is unavailable. Check Routes API access, the server key and quota.",
      503,
    );
  let body;
  try {
    body = await response.json();
  } catch {
    throw new ServiceError(
      "Road routing returned an invalid response. Please try again.",
      503,
    );
  }
  if (!Array.isArray(body?.routes))
    throw new ServiceError(
      "Road routing returned an invalid response. Please try again.",
      503,
    );
  if (body.routes.length === 0)
    throw new ServiceError(
      "No driving route connects these locations. Choose different stops.",
      422,
    );
  const route = body.routes[0];
  if (!route || typeof route !== "object")
    throw new ServiceError(
      "Road routing returned an invalid response. Please try again.",
      503,
    );
  const durationSeconds =
    typeof route.duration === "string" &&
    /^\d+(?:\.\d{1,9})?s$/.test(route.duration)
      ? Number(route.duration.slice(0, -1))
      : NaN;
  const distanceMeters = route.distanceMeters,
    encodedPolyline = route.polyline?.encodedPolyline;
  if (
    !Number.isSafeInteger(distanceMeters) ||
    distanceMeters <= 0 ||
    distanceMeters > 500000 ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0 ||
    durationSeconds > 86400 ||
    typeof encodedPolyline !== "string" ||
    !encodedPolyline.length ||
    encodedPolyline.length > 100000 ||
    !/^[?-~]+$/.test(encodedPolyline)
  )
    throw new ServiceError(
      "This driving route is outside the simulator limits or could not be read.",
      422,
    );
  return { source: "google", distanceMeters, durationSeconds, encodedPolyline };
}
