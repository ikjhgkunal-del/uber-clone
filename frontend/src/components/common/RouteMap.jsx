import { useEffect } from "react";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Polyline,
  Tooltip,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
function Fit({ pickup, destination, driver }) {
  const map = useMap();
  useEffect(() => {
    if (pickup && destination)
      map.fitBounds(
        [
          [pickup.latitude, pickup.longitude],
          [destination.latitude, destination.longitude],
        ],
        { padding: [45, 45], maxZoom: 15 },
      );
  }, [
    map,
    pickup?.latitude,
    pickup?.longitude,
    destination?.latitude,
    destination?.longitude,
  ]);
  useEffect(() => {
    if (
      driver &&
      pickup &&
      destination &&
      !map.getBounds().contains([driver.latitude, driver.longitude])
    )
      map.fitBounds(
        [
          [pickup.latitude, pickup.longitude],
          [destination.latitude, destination.longitude],
          [driver.latitude, driver.longitude],
        ],
        { padding: [45, 45], maxZoom: 15 },
      );
  }, [
    map,
    driver?.latitude,
    driver?.longitude,
    pickup?.latitude,
    pickup?.longitude,
    destination?.latitude,
    destination?.longitude,
  ]);
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}
const latLng = (p) => [p.latitude, p.longitude];
export default function RouteMap({ pickup, destination, driver }) {
  return (
    <div className="route-map-wrap">
      <MapContainer
        center={pickup ? latLng(pickup) : [28.6139, 77.209]}
        zoom={13}
        className="route-map"
        scrollWheelZoom={false}
      >
        <TileLayer
          url={
            import.meta.env.VITE_MAP_TILE_URL ||
            "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          }
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          referrerPolicy="strict-origin-when-cross-origin"
        />
        {pickup && destination && (
          <Polyline
            positions={[latLng(pickup), latLng(destination)]}
            pathOptions={{ color: "#545454", weight: 3, dashArray: "7 8" }}
          />
        )}
        {pickup && (
          <CircleMarker
            center={latLng(pickup)}
            radius={7}
            pathOptions={{
              color: "#fff",
              weight: 3,
              fillColor: "#000",
              fillOpacity: 1,
            }}
          >
            <Tooltip>Pickup: {pickup.label}</Tooltip>
          </CircleMarker>
        )}
        {destination && (
          <CircleMarker
            center={latLng(destination)}
            radius={7}
            pathOptions={{
              color: "#000",
              weight: 3,
              fillColor: "#fff",
              fillOpacity: 1,
            }}
          >
            <Tooltip>Destination: {destination.label}</Tooltip>
          </CircleMarker>
        )}
        {driver && (
          <CircleMarker
            center={latLng(driver)}
            radius={10}
            pathOptions={{
              color: "#fff",
              weight: 3,
              fillColor: "#20834b",
              fillOpacity: 1,
            }}
          >
            <Tooltip permanent direction="top">
              Demo car
            </Tooltip>
          </CircleMarker>
        )}
        <Fit pickup={pickup} destination={destination} driver={driver} />
      </MapContainer>
      <span className="map-simulation-label">
        Illustrative line · not road navigation
      </span>
    </div>
  );
}
