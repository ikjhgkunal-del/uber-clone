import { subscribeRide } from "../../services/socket";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Radio, Clock3, Users, Navigation } from "lucide-react";
import { useDriver } from "../../components/layout/DriverLayout";
import {
  getRideOffers,
  getActiveRide,
  acceptRide,
  declineOffer,
} from "../../services/ride.api";
import usePolling from "../../hooks/usePolling";
import Button from "../../components/common/Button";
import Notice from "../../components/common/Notice";
import { TripPoints, money } from "../../components/common/RideDetails";
import "../../styles/rides.css";
export default function RideRequests() {
  const { availability, refresh: refreshDriver } = useDriver();
  const load = useCallback(async () => {
    const [a, o] = await Promise.all([getActiveRide(), getRideOffers()]);
    return { ride: a.ride, offers: o.offers };
  }, []);
  const { data, error, loading, refresh, receive } = usePolling(load, 4000);
  const [liveStatus, setLiveStatus] = useState("connecting");
  useEffect(
    () =>
      subscribeRide({
        onStatus: setLiveStatus,
        onSnapshot: (snapshot) =>
          receive({
            ride: snapshot.trip.ride,
            offers: snapshot.offers?.offers ?? [],
          }),
      }),
    [receive],
  );
  const [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState(""),
    [now, setNow] = useState(Date.now());
  const navigate = useNavigate();
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const offer = data?.offers?.[0];
  const seconds = offer
    ? Math.max(0, Math.ceil((Date.parse(offer.offerExpiresAt) - now) / 1000))
    : 0;
  async function answer(accept) {
    setBusy(true);
    setActionError("");
    try {
      if (accept) {
        const { ride } = await acceptRide(offer.id);
        await refreshDriver();
        navigate("/driver/rides/" + ride.id);
      } else {
        await declineOffer(offer.offerId);
        await refresh();
      }
    } catch (e) {
      setActionError(e.message);
      void refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-intro">
        <p className="eyebrow">DRIVER WORKSPACE</p>
        <h1>Ride requests</h1>
        <p>Nearby passengers. Your next simulated trip.</p>
      </div>
      {error && <Notice>{error}</Notice>}
      {actionError && <Notice>{actionError}</Notice>}
      {data?.ride ? (
        <div className="empty-state">
          <Navigation size={44} />
          <h2>You have an active ride</h2>
          <p>Finish or cancel it before accepting another.</p>
          <Link
            className="button fit-button"
            to={"/driver/rides/" + data.ride.id}
          >
            Open current ride
          </Link>
        </div>
      ) : offer && seconds > 0 ? (
        <article className="offer-card">
          <div className="offer-heading">
            <strong>{money(offer.fare.total)}</strong>
            <span>
              <Clock3 size={16} />
              {seconds}s to respond
            </span>
          </div>
          <p className="muted-caption">
            Simulated fare · about {offer.fare.durationMinutes} min ·{" "}
            {offer.fare.distanceKm} km
          </p>
          <TripPoints pickup={offer.pickup} destination={offer.destination} />
          <p className="offer-passengers">
            <Users size={17} />
            {offer.passengers} passenger{offer.passengers > 1 ? "s" : ""} ·{" "}
            {offer.passengerName}
          </p>
          {Object.values(offer.preferences).some(Boolean) && (
            <p className="muted-caption">
              {[
                offer.preferences.quietRide && "Quiet ride",
                offer.preferences.coolTemperature && "Cooler temperature",
                offer.preferences.assistanceNeeded && "Assistance requested",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <div className="dialog-actions">
            <button
              className="button secondary-button"
              disabled={busy}
              onClick={() => answer(false)}
            >
              Decline
            </button>
            <Button busy={busy} onClick={() => answer(true)}>
              Accept ride
            </Button>
          </div>
        </article>
      ) : (
        <div className="empty-state">
          <Radio size={44} strokeWidth={1.3} />
          <h2>
            {loading
              ? "Checking requests…"
              : availability.online
                ? "Listening for requests"
                : "You’re offline"}
          </h2>
          <p>
            {availability.online
              ? "Stay on this page. Offers appear when a passenger requests a ride within 10 km."
              : "Go online with a complete profile and active vehicle to receive offers."}
          </p>
          <Link className="button fit-button" to="/driver/availability">
            Manage availability
          </Link>
          <small className="muted-caption">
            {liveStatus === "live"
              ? "Live updates connected. "
              : "Checking for updates automatically. "}
            No real trips or earnings.
          </small>
        </div>
      )}
    </>
  );
}
