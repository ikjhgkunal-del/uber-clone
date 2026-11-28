import { lazy, Suspense, useState } from "react";
import { MapPin, Navigation } from "lucide-react";
import Modal from "./Modal";
import Input from "./Input";
import Button from "./Button";
const MapPicker = lazy(() => import("./MapPicker"));
export default function LocationDialog({ location, title, onClose, onSave }) {
  const [draft, setDraft] = useState(location);
  const valid =
    draft.latitude !== "" &&
    draft.longitude !== "" &&
    Number.isFinite(Number(draft.latitude)) &&
    Number.isFinite(Number(draft.longitude)) &&
    Math.abs(Number(draft.latitude)) <= 90 &&
    Math.abs(Number(draft.longitude)) <= 180;
  const point = valid
    ? { latitude: Number(draft.latitude), longitude: Number(draft.longitude) }
    : null;
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      description="Enter a place name and choose its matching point. Addresses are not automatically geocoded."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) {
            onSave({ ...point, label: draft.label.trim() });
            onClose();
          }
        }}
      >
        <Input
          label="Place name or address"
          required
          minLength={3}
          maxLength={300}
          icon={MapPin}
          value={draft.label}
          onChange={(e) => setDraft({ ...draft, label: e.target.value })}
        />
        <Suspense
          fallback={
            <div className="place-map map-placeholder">Loading map…</div>
          }
        >
          <MapPicker
            value={point}
            onChange={(p) =>
              setDraft({
                ...draft,
                latitude: Number(p.latitude.toFixed(6)),
                longitude: Number(p.longitude.toFixed(6)),
              })
            }
          />
        </Suspense>
        <div className="two-fields">
          <Input
            label="Latitude"
            icon={Navigation}
            type="number"
            min={-90}
            max={90}
            step="any"
            required
            value={draft.latitude}
            onChange={(e) => setDraft({ ...draft, latitude: e.target.value })}
          />
          <Input
            label="Longitude"
            icon={Navigation}
            type="number"
            min={-180}
            max={180}
            step="any"
            required
            value={draft.longitude}
            onChange={(e) => setDraft({ ...draft, longitude: e.target.value })}
          />
        </div>
        <Button disabled={!valid}>Use this location</Button>
      </form>
    </Modal>
  );
}
