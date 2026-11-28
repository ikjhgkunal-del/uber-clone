import { setOptions, importLibrary } from "@googlemaps/js-api-loader";
import { api } from "./api";
let startup;
let authFailed = false;
export function mapsReady() {
  if (!startup)
    startup = (async () => {
      const config = await api("/rides/maps/config");
      if (!config.browserKey)
        throw new Error(
          "Google Maps is not configured. Add GOOGLE_MAPS_BROWSER_KEY to the root .env and recreate Ride Service.",
        );
      const previous = window.gm_authFailure;
      window.gm_authFailure = () => {
        authFailed = true;
        window.dispatchEvent(new Event("maps-auth-failed"));
        previous?.();
      };
      setOptions({
        key: config.browserKey,
        v: "quarterly",
        language: "en",
        region: "IN",
        authReferrerPolicy: "origin",
      });
      const [maps, marker] = await Promise.all([
        importLibrary("maps"),
        importLibrary("marker"),
      ]);
      if (authFailed)
        throw new Error(
          "Google Maps could not authorize this site. Check billing, enabled APIs and website restrictions.",
        );
      return { maps, marker, mapId: config.mapId };
    })().catch((error) => {
      startup = null;
      throw error;
    });
  return startup;
}
export async function placesReady() {
  await mapsReady();
  return importLibrary("places");
}
export async function reverseLocation(point) {
  await mapsReady();
  const { Geocoder } = await importLibrary("geocoding");
  const { results } = await new Geocoder().geocode({
    location: { lat: point.latitude, lng: point.longitude },
  });
  return results[0]?.formatted_address?.slice(0, 300) || "Dropped pin";
}
export async function drivingRoute(pickup, destination) {
  await mapsReady();
  const [{ Route }, { encoding }] = await Promise.all([
    importLibrary("routes"),
    importLibrary("geometry"),
  ]);
  const { routes } = await Route.computeRoutes({
    origin: { lat: pickup.latitude, lng: pickup.longitude },
    destination: { lat: destination.latitude, lng: destination.longitude },
    travelMode: "DRIVING",
    routingPreference: "TRAFFIC_UNAWARE",
    fields: ["path", "distanceMeters", "durationMillis"],
  });
  const route = routes[0];
  if (!route?.path?.length) throw new Error("No driving route available");
  return {
    source: "google",
    encodedPolyline: encoding.encodePath(route.path),
    distanceMeters: route.distanceMeters,
    durationSeconds: route.durationMillis / 1000,
  };
}
