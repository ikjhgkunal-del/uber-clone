import { lazy, Suspense, useState } from "react";
import { Link } from "react-router-dom";
import {
  CarFront,
  MapPin,
  Navigation,
  ChevronRight,
  Power,
} from "lucide-react";
import { useDriver } from "../../components/layout/DriverLayout";
import { useDriverRequests } from "../../components/common/DriverRequests";
import { setDriverAvailability } from "../../services/driver.api";
import LocationDialog from "../../components/common/LocationDialog";
import Notice from "../../components/common/Notice";
const GoogleMap = lazy(() => import("../../components/common/GoogleMap"));
export default function Dashboard() {
  const { availability, setAvailability, profile, vehicles } = useDriver();
  const { data, error: requestsError, liveStatus } = useDriverRequests();
  const [point, setPoint] = useState(
    availability.location
      ? { ...availability.location, label: "Current demo location" }
      : {
          label: "Connaught Place, New Delhi",
          latitude: 28.6315,
          longitude: 77.2167,
        },
  );
  const [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const vehicle = vehicles.find((v) => v.isActive),
    rideId = availability.activeRideId || data?.ride?.id;
  async function toggle() {
    setBusy(true);
    setError("");
    try {
      const result = await setDriverAvailability(
        availability.online
          ? { online: false }
          : {
              online: true,
              latitude: point.latitude,
              longitude: point.longitude,
            },
      );
      setAvailability(result.availability);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="driver-home" aria-label="Driver map">
      <div className="driver-home-map">
        <Suspense
          fallback={
            <div className="route-map map-placeholder">Loading map…</div>
          }
        >
          <GoogleMap
            pickup={availability.location || point}
            driver={availability.online ? availability.location : null}
          />
        </Suspense>
      </div>
      <div
        className={
          "driver-home-status" + (availability.online ? " online" : "")
        }
      >
        <span />
        {rideId
          ? "Trip in progress"
          : availability.online
            ? "You’re online"
            : "You’re offline"}
      </div>
      <div className="driver-home-panel">
        <h1>
          {rideId
            ? "Your next stop awaits"
            : availability.online
              ? "Finding your next trip"
              : "Ready when you are"}
        </h1>
        <p>
          {rideId
            ? "Follow your current trip and update its progress."
            : availability.online
              ? "Nearby ride requests will appear here automatically."
              : "Choose a demo location and go online to receive ride requests."}
        </p>
        {error && <Notice>{error}</Notice>}
        {requestsError && availability.online && (
          <Notice>{requestsError}</Notice>
        )}
        {rideId ? (
          <Link className="button" to={"/driver/rides/" + rideId}>
            <Navigation size={19} />
            Open current ride
          </Link>
        ) : (
          <>
            {!availability.online && (
              <button
                className="settings-row driver-location-choice"
                onClick={() => setEditing(true)}
              >
                <div>
                  <strong>Demo location</strong>
                  <p>{point.label}</p>
                </div>
                <MapPin size={20} />
              </button>
            )}
            {!availability.eligible && (
              <div className="driver-setup-links">
                <p>Finish your setup to go online.</p>
                <Link to="/driver/profile">
                  Driver details
                  <ChevronRight size={16} />
                </Link>
                <Link to="/driver/vehicles">
                  Choose a vehicle
                  <ChevronRight size={16} />
                </Link>
                {!profile.emailVerified && (
                  <Link to="/driver/security">
                    Verify your email
                    <ChevronRight size={16} />
                  </Link>
                )}
              </div>
            )}
            <button
              className="button driver-go-button"
              aria-label={availability.online ? "Go offline" : "Go online"}
              disabled={
                busy || (!availability.online && !availability.eligible)
              }
              onClick={toggle}
            >
              <Power size={20} />
              {busy ? "Updating…" : availability.online ? "Go offline" : "GO"}
            </button>
          </>
        )}
        <div className="driver-home-vehicle">
          <CarFront size={22} />
          <span>
            {vehicle
              ? vehicle.make + " " + vehicle.model + " · " + vehicle.plate
              : "No active vehicle"}
          </span>
        </div>
        <div className="driver-home-links">
          <Link to="/driver/availability">Availability</Link>
          <Link to="/driver/history">Trip activity</Link>
        </div>
        <p className="driver-home-note">
          {availability.online
            ? liveStatus === "live"
              ? "Live requests connected. "
              : "Checking for requests. "
            : ""}
          Simulator only. No real trips or earnings.
        </p>
      </div>
      {availability.online && !rideId && (
        <div className="driver-listening-bar" aria-hidden="true">
          <span />
        </div>
      )}
      {editing && (
        <LocationDialog
          title="Choose demo location"
          location={point}
          onClose={() => setEditing(false)}
          onSave={setPoint}
        />
      )}
    </section>
  );
}
