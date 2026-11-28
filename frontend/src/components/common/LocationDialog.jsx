import { lazy, Suspense, useRef, useState } from "react";
import { Navigation } from "lucide-react";
import Modal from "./Modal";
import Input from "./Input";
import Button from "./Button";
import LocationSearch from "./LocationSearch";
import { reverseLocation } from "../../services/maps";
const MapPicker = lazy(() => import("./MapPicker"));
export default function LocationDialog({ location, title, onClose, onSave }) {
  const [point, setPoint] = useState(location ?? null),
    [pinStatus, setPinStatus] = useState(""),
    revision = useRef(0);
  function choose(value) {
    revision.current++;
    setPoint(value);
    setPinStatus("");
  }
  async function pin(p) {
    const version = ++revision.current;
    setPoint({ ...p, label: "Dropped pin" });
    setPinStatus("Finding the address...");
    try {
      const label = await reverseLocation(p);
      if (version === revision.current) {
        setPoint({ ...p, label });
        setPinStatus("");
      }
    } catch {
      if (version === revision.current)
        setPinStatus("Pin selected. Its address could not be looked up.");
    }
  }
  function coordinate(name, text) {
    revision.current++;
    setPinStatus("");
    setPoint((old) => ({ ...old, label: "Custom location", [name]: text }));
  }
  const valid =
    point &&
    point.latitude !== "" &&
    point.latitude != null &&
    point.longitude !== "" &&
    point.longitude != null &&
    Number.isFinite(Number(point.latitude)) &&
    Number.isFinite(Number(point.longitude)) &&
    Math.abs(Number(point.latitude)) <= 90 &&
    Math.abs(Number(point.longitude)) <= 180;
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) {
          revision.current++;
          onClose();
        }
      }}
      title={title}
      description="Search an address, select a suggestion, or place a pin on the map."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) {
            revision.current++;
            onSave({
              ...point,
              latitude: Number(point.latitude),
              longitude: Number(point.longitude),
            });
            onClose();
          }
        }}
      >
        <LocationSearch
          label="Place name or address"
          value={point}
          onChange={choose}
          near={location}
        />
        <Suspense
          fallback={
            <div className="place-map map-placeholder">Loading map...</div>
          }
        >
          <MapPicker value={valid ? point : null} onChange={pin} />
        </Suspense>
        {pinStatus && (
          <p role="status" className="muted-caption">
            {pinStatus}
          </p>
        )}
        <details className="location-coordinates">
          <summary>Enter coordinates manually</summary>
          <div className="two-fields">
            <Input
              label="Latitude"
              icon={Navigation}
              type="number"
              min={-90}
              max={90}
              step="any"
              value={point?.latitude ?? ""}
              onChange={(e) => coordinate("latitude", e.target.value)}
            />
            <Input
              label="Longitude"
              icon={Navigation}
              type="number"
              min={-180}
              max={180}
              step="any"
              value={point?.longitude ?? ""}
              onChange={(e) => coordinate("longitude", e.target.value)}
            />
          </div>
        </details>
        <Button disabled={!valid}>Use this location</Button>
      </form>
    </Modal>
  );
}
