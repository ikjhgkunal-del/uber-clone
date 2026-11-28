import { MapPin, Square, CarFront, UserRound } from "lucide-react";
export const money = (amount, currency = "INR") =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amount / 100);
export const statusLabel = {
  searching: "Finding a driver",
  accepted: "Driver on the way",
  arrived: "Driver has arrived",
  in_progress: "On your trip",
  completed: "Trip completed",
  cancelled: "Trip cancelled",
  no_driver: "No driver found",
};
export function TripPoints({ pickup, destination }) {
  return (
    <div className="trip-points">
      <div>
        <MapPin size={17} />
        <span>
          <small>Pickup</small>
          <strong>{pickup.label}</strong>
        </span>
      </div>
      <div>
        <Square size={15} />
        <span>
          <small>Destination</small>
          <strong>{destination.label}</strong>
        </span>
      </div>
    </div>
  );
}
export function FareDetails({ fare }) {
  return (
    <div className="fare-details">
      <div>
        <span>Base fare</span>
        <span>{money(fare.base)}</span>
      </div>
      <div>
        <span>Distance · {fare.distanceKm} km</span>
        <span>{money(fare.distance)}</span>
      </div>
      <div>
        <span>Time · about {fare.durationMinutes} min</span>
        <span>{money(fare.time)}</span>
      </div>
      {fare.minimumAdjustment > 0 && (
        <div>
          <span>Minimum fare adjustment</span>
          <span>{money(fare.minimumAdjustment)}</span>
        </div>
      )}
      <div className="fare-total">
        <strong>Simulated total</strong>
        <strong>{money(fare.total)}</strong>
      </div>
      <small>
        Estimated distance and time. Fixed simulator fare; no payment is
        charged.
      </small>
    </div>
  );
}
export function DriverCard({ driver }) {
  if (!driver) return null;
  return (
    <div className="trip-driver">
      <div className="tile-icon">
        <CarFront size={30} />
      </div>
      <div>
        <strong>
          {driver.vehicle.make} {driver.vehicle.model}
        </strong>
        <p>
          {driver.vehicle.color} ·{" "}
          <span className="plate-tag">{driver.vehicle.plate}</span>
        </p>
        <small>
          <UserRound size={13} />
          {driver.name}
        </small>
      </div>
    </div>
  );
}
