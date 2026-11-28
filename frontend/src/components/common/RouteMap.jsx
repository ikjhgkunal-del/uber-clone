import { memo, useEffect, useState } from "react";
import GoogleMap from "./GoogleMap";
import { api } from "../../services/api";
import { drivingRoute } from "../../services/maps";
function RouteMap(props) {
  const [loaded, setLoaded] = useState(null),
    [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    let active = true;
    setLoaded(null);
    setError("");
    if (props.rideId && props.routeSource === "google")
      api("/rides/" + props.rideId + "/route")
        .then((result) => {
          if (active) {
            setLoaded(result.route);
            if (!result.route)
              setError(
                "Driving route unavailable. Showing the selected stops.",
              );
          }
        })
        .catch(() => {
          if (active)
            setError(
              "Road route unavailable. Your trip details remain available.",
            );
        });
    return () => {
      active = false;
    };
  }, [props.rideId, props.routeSource]);
  const pLat = props.pickup?.latitude,
    pLng = props.pickup?.longitude,
    dLat = props.destination?.latitude,
    dLng = props.destination?.longitude;
  const hasServerRoute = Boolean(props.route);
  useEffect(() => {
    let active = true;
    setPreview(null);
    if (
      hasServerRoute ||
      props.routeSource === "google" ||
      pLat == null ||
      dLat == null
    )
      return;
    const timer = setTimeout(() => {
      drivingRoute(
        { latitude: pLat, longitude: pLng },
        { latitude: dLat, longitude: dLng },
      )
        .then((route) => {
          if (active) setPreview(route);
        })
        .catch(() => {}); // Manual-coordinate booking remains usable without the optional provider.
    }, 800);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [pLat, pLng, dLat, dLng, hasServerRoute, props.routeSource]);
  const route = props.route || loaded || preview;
  return (
    <div className="route-map-wrap">
      <GoogleMap {...props} route={route} />
      <span className="map-simulation-label">
        {error ||
          (route
            ? preview && !props.route
              ? `Google route preview · ${(route.distanceMeters / 1000).toFixed(1)} km · ${Math.ceil(route.durationSeconds / 60)} min`
              : "Driving route · simulated trip"
            : props.routeSource === "google"
              ? "Loading driving route…"
              : "Location preview · demo distance estimate")}
      </span>
    </div>
  );
}
const same = (a, b) =>
  a?.latitude === b?.latitude &&
  a?.longitude === b?.longitude &&
  a?.label === b?.label;
export default memo(
  RouteMap,
  (a, b) =>
    same(a.pickup, b.pickup) &&
    same(a.destination, b.destination) &&
    same(a.driver, b.driver) &&
    a.route === b.route &&
    a.rideId === b.rideId &&
    a.routeSource === b.routeSource,
);
