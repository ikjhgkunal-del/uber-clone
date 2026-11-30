import VehicleArt from "./VehicleArt";
import { MapPin, Square, UserRound } from "lucide-react";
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
        <span>Ride category</span>
        <span>{fare.rideName ?? "Uber Go"}</span>
      </div>
      <div>
        <span>Base fare</span>
        <span>{money(fare.base)}</span>
      </div>
      <div>
        <span>
          {fare.routeSource === "google" ? "Driving distance" : "Demo distance"}{" "}
          · {fare.distanceKm} km
        </span>
        <span>{money(fare.distance)}</span>
      </div>
      <div>
        <span>
          {fare.routeSource === "google" ? "Travel time" : "Demo time"} · about{" "}
          {fare.durationMinutes} min
        </span>
        <span>{money(fare.time)}</span>
      </div>
      {(fare.surgeAmount ?? 0) > 0 && (
        <div>
          <span>High demand · {fare.surgeMultiplier}×</span>
          <span>{money(fare.surgeAmount)}</span>
        </div>
      )}
      {fare.minimumAdjustment > 0 && (
        <div>
          <span>Minimum fare adjustment</span>
          <span>{money(fare.minimumAdjustment)}</span>
        </div>
      )}
      {[
        ["bookingFee", "Booking fee"],
        ["tolls", "Estimated tolls"],
        ["surcharge", "Surcharges"],
        ["tax", "Configured demo tax"],
      ]
        .filter(([key]) => (fare[key] ?? 0) > 0)
        .map(([key, label]) => (
          <div key={key}>
            <span>{label}</span>
            <span>{money(fare[key])}</span>
          </div>
        ))}
      <div className="fare-total">
        <strong>Simulated total</strong>
        <strong>{money(fare.total)}</strong>
      </div>
      <small>
        {fare.routeSource === "google"
          ? "Driving distance and time by Google Maps, without live traffic. "
          : "Demo distance and time estimates, without road routing. "}
        Upfront total includes the listed extras. No real money is collected.
      </small>
    </div>
  );
}
export function DriverCard({ driver }) {
  if (!driver) return null;
  return (
    <div className="trip-driver">
      <div className="tile-icon">
        <VehicleArt type={driver.vehicle.vehicleType} />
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
