import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { mapsReady } from "../../services/maps";
const latLng = (p) => ({ lat: Number(p.latitude), lng: Number(p.longitude) });
export default function GoogleMap({
  pickup,
  destination,
  driver,
  onPick,
  compact = false,
  route,
}) {
  const element = useRef(null),
    instance = useRef(null),
    latest = useRef({ onPick }),
    overlays = useRef([]),
    [ready, setReady] = useState(false),
    [error, setError] = useState("");
  latest.current.onPick = onPick;
  useEffect(() => {
    let disposed = false,
      listener,
      observer,
      frame = 0;
    const fail = () =>
      setError(
        "Google Maps could not authorize this site. Check billing, API access and website restrictions.",
      );
    window.addEventListener("maps-auth-failed", fail);
    mapsReady()
      .then(({ maps, marker, mapId }) => {
        if (disposed) return;
        const map = new maps.Map(element.current, {
          center: { lat: 28.6139, lng: 77.209 },
          zoom: 13,
          mapId,
          disableDefaultUI: true,
          zoomControl: true,
          fullscreenControl: true,
          gestureHandling: "cooperative",
          clickableIcons: false,
        });
        instance.current = { map, maps, marker };
        listener = map.addListener("click", (event) => {
          if (event.latLng)
            latest.current.onPick?.({
              latitude: event.latLng.lat(),
              longitude: event.latLng.lng(),
            });
        });
        let width = 0,
          height = 0;
        observer = new ResizeObserver(([entry]) => {
          const w = Math.round(entry.contentRect.width),
            h = Math.round(entry.contentRect.height);
          if (w === width && h === height) return;
          width = w;
          height = h;
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            window.google.maps.event.trigger(map, "resize");
          });
        });
        observer.observe(element.current);
        setReady(true);
      })
      .catch(() => {
        if (!disposed)
          setError(
            "Google Maps is unavailable. Check the Maps key, billing and network connection.",
          );
      });
    return () => {
      disposed = true;
      listener?.remove();
      observer?.disconnect();
      cancelAnimationFrame(frame);
      overlays.current.forEach((o) => {
        if (typeof o.setMap === "function") o.setMap(null);
        else o.map = null;
      });
      overlays.current = [];
      instance.current = null;
      window.removeEventListener("maps-auth-failed", fail);
    };
  }, []);
  const pLat = pickup?.latitude,
    pLng = pickup?.longitude,
    dLat = destination?.latitude,
    dLng = destination?.longitude;
  const encodedPolyline = route?.encodedPolyline;
  useEffect(() => {
    if (!ready || !instance.current) return;
    const { map } = instance.current;
    const points = [pickup, destination].filter(Boolean);
    if (points.length === 1) {
      map.panTo(latLng(points[0]));
      map.setZoom(15);
    } else if (points.length > 1) {
      const bounds = new window.google.maps.LatLngBounds();
      points.forEach((p) => bounds.extend(latLng(p)));
      map.fitBounds(bounds, 55);
    }
  }, [ready, pLat, pLng, dLat, dLng]);
  useEffect(() => {
    if (!ready || !instance.current) return;
    overlays.current.forEach((o) => {
      if (typeof o.setMap === "function") o.setMap(null);
      else o.map = null;
    });
    const { map, marker } = instance.current;
    const items = [];
    for (const [point, text, color] of [
      [pickup, "P", "#000"],
      [destination, "D", "#fff"],
      [driver, "Car", "#20834b"],
    ]) {
      if (!point) continue;
      const pin = document.createElement("div");
      pin.className = "google-trip-pin";
      pin.textContent = text;
      pin.style.background = color;
      pin.style.color = color === "#fff" ? "#000" : "#fff";
      items.push(
        new marker.AdvancedMarkerElement({
          map,
          position: latLng(point),
          content: pin,
          title: point.label || "Simulated driver",
        }),
      );
    }
    overlays.current = items;
  }, [
    ready,
    pLat,
    pLng,
    dLat,
    dLng,
    pickup?.label,
    destination?.label,
    driver?.latitude,
    driver?.longitude,
  ]);
  useEffect(() => {
    if (!ready || !instance.current || !encodedPolyline) return;
    let disposed = false,
      line;
    const { map, maps } = instance.current;
    window.google.maps
      .importLibrary("geometry")
      .then(({ encoding }) => {
        if (disposed) return;
        const path = encoding.decodePath(encodedPolyline);
        line = new maps.Polyline({
          map,
          path,
          strokeColor: "#111",
          strokeOpacity: 0.9,
          strokeWeight: 5,
        });
        const bounds = new window.google.maps.LatLngBounds();
        path.forEach((point) => bounds.extend(point));
        map.fitBounds(bounds, 55);
      })
      .catch(() => {
        if (!disposed)
          setError(
            "The driving route could not be displayed. Please reload the page.",
          );
      });
    return () => {
      disposed = true;
      line?.setMap(null);
    };
  }, [ready, encodedPolyline]);
  return (
    <div className="google-map-wrap">
      <div
        ref={element}
        className={compact ? "place-map" : "route-map"}
        aria-label={
          compact
            ? "Choose a point on Google Maps"
            : "Ride locations on Google Maps"
        }
      />
      {error && (
        <div className="google-map-error" role="alert">
          <MapPin size={22} />
          <p>{error}</p>
        </div>
      )}
      {!error && !ready && (
        <div className="google-map-loading" role="status">
          Loading Google Maps...
        </div>
      )}
    </div>
  );
}
