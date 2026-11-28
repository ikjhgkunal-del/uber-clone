import GoogleMap from "./GoogleMap";
export default function MapPicker({ value, onChange }) {
  return (
    <div>
      <GoogleMap pickup={value} onPick={onChange} compact />
      <small>
        Click or tap to place a pin. Drag to explore; use two fingers to move
        the map on mobile.
      </small>
    </div>
  );
}
