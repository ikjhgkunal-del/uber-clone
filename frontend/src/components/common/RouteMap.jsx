import { memo } from "react";
import GoogleMap from "./GoogleMap";
function RouteMap(props) {
  return (
    <div className="route-map-wrap">
      <GoogleMap {...props} />
      <span className="map-simulation-label">
        Illustrative line - not road navigation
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
    same(a.driver, b.driver),
);
