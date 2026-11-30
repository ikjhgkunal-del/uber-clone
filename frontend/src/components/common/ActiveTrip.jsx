import { subscribeRide } from "../../services/socket";
import PaymentStatus from "./PaymentStatus";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CarFront, Clock3, Navigation, Check, CreditCard } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { getActiveRide, getRide, rideAction } from "../../services/ride.api";
import usePolling from "../../hooks/usePolling";
import Button from "./Button";
import Notice from "./Notice";
import Modal from "./Modal";
import {
  TripPoints,
  FareDetails,
  DriverCard,
  statusLabel,
  money,
} from "./RideDetails";
import "../../styles/rides.css";
const RouteMap = lazy(() => import("./RouteMap"));
const ended = ["completed", "cancelled", "no_driver"];
export default function ActiveTrip({ onDriverChange }) {
  const { id } = useParams(),
    navigate = useNavigate(),
    { session } = useAuth();
  const role = session.user.role === "driver" ? "driver" : "passenger";
  const load = useCallback(() => (id ? getRide(id) : getActiveRide()), [id]);
  const { data, error, loading, refresh, receive } = usePolling(
    load,
    3000,
    (result) => !ended.includes(result?.ride?.status),
  );
  const ride = data?.ride;
  const [liveStatus, setLiveStatus] = useState("connecting");
  useEffect(
    () =>
      subscribeRide({
        rideId: id,
        onSnapshot: (snapshot) => receive(snapshot.trip),
        onStatus: setLiveStatus,
      }),
    [id, receive],
  );
  const [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState(""),
    [message, setMessage] = useState(""),
    [cancelling, setCancelling] = useState(false),
    [reason, setReason] = useState("Plans changed");
  useEffect(() => {
    if (!id && ride)
      navigate("/" + role + "/rides/" + ride.id, { replace: true });
  }, [id, ride?.id, navigate, role]);
  async function run(action) {
    setBusy(true);
    setActionError("");
    setMessage("");
    try {
      await rideAction(
        ride.id,
        action,
        ride.version,
        action === "cancel" ? reason : undefined,
      );
      await refresh();
      if (onDriverChange) await onDriverChange();
      if (action === "simulate")
        setMessage(
          "Demo car moved toward " +
            (ride.status === "accepted" ? "pickup." : "your destination."),
        );
      setCancelling(false);
    } catch (e) {
      setActionError(e.message);
      void refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  if (loading)
    return (
      <div className="section-loading" role="status">
        Loading your ride…
      </div>
    );
  if (!ride)
    return (
      <>
        <div className="page-intro">
          <p className="eyebrow">YOUR RIDES</p>
          <h1>No active ride</h1>
          <p>
            {role === "driver"
              ? "Accepted trips appear here."
              : "Your next journey is a few clicks away."}
          </p>
        </div>
        {error && <Notice>{error}</Notice>}
        <Link
          className="button fit-button"
          to={role === "driver" ? "/driver/requests" : "/passenger/book"}
        >
          {role === "driver" ? "View ride requests" : "Book a ride"}
        </Link>
      </>
    );
  const terminal = ended.includes(ride.status);
  const next = {
    accepted: ["arrive", "Arrived at pickup"],
    arrived: ["start", "Start trip"],
    in_progress: ["complete", "Complete trip"],
  }[ride.status];
  const tripSummary = (
    <>
      <div className="page-intro page-intro-actions">
        <div>
          <p className="eyebrow">
            {terminal ? "RIDE DETAILS" : "YOUR CURRENT RIDE"}
          </p>
          <h1>{statusLabel[ride.status]}</h1>
          <p>
            {ride.status === "searching"
              ? "We’re confirming an available driver nearby."
              : ride.status === "no_driver"
                ? "No driver accepted in time. Try again when a driver is online nearby."
                : ride.status === "cancelled"
                  ? "This simulated ride has ended. No cancellation fee was charged."
                  : ride.status === "completed"
                    ? "You’ve arrived. No real payment was charged."
                    : role === "driver"
                      ? "Move the demo car toward the next stop, then advance the trip."
                      : "Meet your driver at the pickup point. Follow your trip on the map."}
          </p>
        </div>
        <span className={"ride-state " + ride.status}>
          <CarFront size={16} />
          {statusLabel[ride.status]}
        </span>
      </div>
      <p className="eyebrow" role="status">
        {liveStatus === "live"
          ? "Live updates connected"
          : "Checking for updates automatically"}
      </p>
      {error && (
        <Notice>{error} Displaying the last received ride state.</Notice>
      )}
      {actionError && <Notice>{actionError}</Notice>}
      {message && <Notice type="success">{message}</Notice>}
    </>
  );
  return (
    <section
      className={role === "passenger" ? "passenger-trip" : "driver-trip"}
      aria-label="Ride status"
    >
      {role === "driver" && tripSummary}
      <div className="trip-grid">
        <div className="trip-info">
          {role === "passenger" && tripSummary}
          {ride.status === "searching" && (
            <div className="searching-driver">
              <div className="search-pulse">
                <CarFront size={36} />
              </div>
              <strong>Finding your next ride</strong>
              <small>
                <Clock3 size={14} />
                Keep this page open for updates.
              </small>
            </div>
          )}
          <DriverCard driver={ride.driver} />
          {role === "driver" && (
            <div className="trip-passenger">
              <strong>Passenger · {ride.passengerName}</strong>
              <p>
                {ride.passengers} passenger{ride.passengers > 1 ? "s" : ""}
                {ride.preferences.quietRide ? " · Quiet ride requested" : ""}
                {ride.preferences.coolTemperature
                  ? " · Cooler temperature requested"
                  : ""}
                {ride.preferences.assistanceNeeded
                  ? " · Assistance requested"
                  : ""}
              </p>
            </div>
          )}
          <TripPoints pickup={ride.pickup} destination={ride.destination} />
          {!terminal && ride.driverId && (
            <ol className="trip-steps">
              {[
                ["accepted", "On the way"],
                ["arrived", "At pickup"],
                ["in_progress", "On trip"],
              ].map(([status, label], index) => (
                <li
                  className={
                    ["accepted", "arrived", "in_progress"].indexOf(
                      ride.status,
                    ) >= index
                      ? "done"
                      : ""
                  }
                  key={status}
                >
                  <span>
                    {["accepted", "arrived", "in_progress"].indexOf(
                      ride.status,
                    ) > index ? (
                      <Check size={13} />
                    ) : (
                      index + 1
                    )}
                  </span>
                  {label}
                </li>
              ))}
            </ol>
          )}
          {role === "driver" && !terminal && (
            <div className="driver-trip-controls">
              {["accepted", "in_progress"].includes(ride.status) && (
                <button
                  className="button secondary-button"
                  disabled={busy}
                  onClick={() => run("simulate")}
                >
                  <Navigation size={18} />
                  Move demo car{" "}
                  {ride.status === "accepted"
                    ? "to pickup"
                    : "toward destination"}
                </button>
              )}
              {next && (
                <Button busy={busy} onClick={() => run(next[0])}>
                  {next[1]}
                </Button>
              )}
            </div>
          )}
          {role === "passenger" ? (
            <>
              <div className="trip-fare-summary">
                <CreditCard size={24} />
                <div>
                  <strong>{money(ride.fare.total)}</strong>
                  <span>{ride.fare.rideName ?? "Uber Go"} · Demo payment</span>
                </div>
              </div>
              <details className="trip-fare-disclosure">
                <summary>Fare details</summary>
                <FareDetails fare={ride.fare} />
              </details>
            </>
          ) : (
            <FareDetails fare={ride.fare} />
          )}
          {ride.status === "completed" && <PaymentStatus rideId={ride.id} />}
          {ride.cancellationReason && (
            <p className="muted-caption">
              Cancelled by{" "}
              {ride.cancelledBy === "customer" ? "passenger" : "driver"}:{" "}
              {ride.cancellationReason}
            </p>
          )}
          {!terminal && (
            <button
              className="text-button cancel-trip"
              disabled={busy}
              onClick={() => {
                setCancelling(true);
                setActionError("");
              }}
            >
              Cancel ride
            </button>
          )}
          {terminal && (
            <div className="dialog-actions">
              <Link
                className="button"
                to={role === "driver" ? "/driver/requests" : "/passenger/book"}
              >
                {role === "driver"
                  ? "Find another request"
                  : "Book another ride"}
              </Link>
              <Link
                className="button secondary-button"
                to={"/" + role + "/history"}
              >
                Ride history
              </Link>
            </div>
          )}
          <details className="trip-reference">
            <summary>Trip information</summary>
            <p className="muted-caption">
              Ride ID · {ride.id}
              <br />
              Updates refresh every 3 seconds. All travel and fares are
              simulated.
            </p>
          </details>
        </div>
        <div className="trip-map">
          <Suspense
            fallback={
              <div className="route-map map-placeholder">Loading map…</div>
            }
          >
            <RouteMap
              pickup={ride.pickup}
              destination={ride.destination}
              driver={ride.driverLocation}
              rideId={ride.id}
              routeSource={ride.fare.routeSource}
            />
          </Suspense>
          {ride.locationUnavailable && (
            <Notice type="info">
              Driver location is temporarily unavailable.
            </Notice>
          )}
          {ride.driverId && !terminal && ride.driverOnline === false && (
            <Notice type="info">
              The driver’s location is offline.{" "}
              {role === "driver" && (
                <Link to="/driver/availability">
                  Go online to move the demo car.
                </Link>
              )}
            </Notice>
          )}
        </div>
      </div>
      <Modal
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancel this ride?"
        description="This ends the simulated trip for both accounts. No cancellation fee is charged."
        busy={busy}
      >
        <label className="field">
          Reason
          <select
            value={reason}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
          >
            {[
              "Plans changed",
              "Pickup location changed",
              "Wait time is too long",
              "Safety concern",
              "Other reason",
            ].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        {actionError && <Notice>{actionError}</Notice>}
        <div className="dialog-actions">
          <button
            className="button secondary-button"
            disabled={busy}
            onClick={() => setCancelling(false)}
          >
            Keep ride
          </button>
          <Button
            busy={busy}
            className="danger-button"
            onClick={() => run("cancel")}
          >
            Cancel ride
          </Button>
        </div>
      </Modal>
    </section>
  );
}
