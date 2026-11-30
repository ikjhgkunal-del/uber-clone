import LocationSearch from "../../components/common/LocationSearch";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  MapPin,
  Square,
  ArrowDownUp,
  CarFront,
  Users,
  Clock3,
  ShieldCheck,
  UserRound,
  Wallet,
  ChevronRight,
} from "lucide-react";
import { usePassenger } from "../../components/layout/PassengerLayout";
import { createQuote, bookRide, getActiveRide } from "../../services/ride.api";
import usePolling from "../../hooks/usePolling";
import Button from "../../components/common/Button";
import Notice from "../../components/common/Notice";
import LocationDialog from "../../components/common/LocationDialog";
import { money, FareDetails } from "../../components/common/RideDetails";
import "../../styles/rides.css";
const RouteMap = lazy(() => import("../../components/common/RouteMap"));
const demoPickup = {
    label: "Demo · Connaught Place, New Delhi",
    latitude: 28.6315,
    longitude: 77.2167,
  },
  demoDestination = {
    label: "Demo · India Gate, New Delhi",
    latitude: 28.6129,
    longitude: 77.2295,
  };
export default function BookRide() {
  const { profile, places } = usePassenger();
  const [params] = useSearchParams();
  const saved = places.find((p) => p.id === params.get("place"));
  const [pickup, setPickup] = useState(demoPickup),
    [destination, setDestination] = useState(
      saved
        ? {
            label: saved.address,
            latitude: saved.latitude,
            longitude: saved.longitude,
          }
        : demoDestination,
    ),
    [passengers, setPassengers] = useState(1),
    [editing, setEditing] = useState(null),
    [quote, setQuote] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [now, setNow] = useState(Date.now());
  const key = useRef(null);
  const navigate = useNavigate();
  const load = useCallback(() => getActiveRide(), []);
  const active = usePolling(load, 10000);
  useEffect(() => {
    setQuote(null);
    key.current = null;
  }, [pickup, destination, passengers]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const expired = quote && Date.parse(quote.expiresAt) <= now;
  async function estimate(e) {
    e.preventDefault();
    if (!pickup || !destination) {
      setError(
        "Select a matching pickup and destination before estimating the fare.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await createQuote({ pickup, destination, passengers });
      setQuote(result.quote);
      key.current = crypto.randomUUID();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function request() {
    setBusy(true);
    setError("");
    try {
      const { ride } = await bookRide(quote.id, key.current);
      navigate("/passenger/rides/" + ride.id);
    } catch (e) {
      setError(e.message);
      void active.refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={"rider-booking" + (quote ? " with-quote" : "")}
      aria-label="Book a ride"
    >
      <div className="rider-search-column">
        <form className="rider-search-card" onSubmit={estimate}>
          <h1>Get a ride</h1>
          {quote && (
            <button
              type="button"
              className="text-button mobile-edit-trip"
              onClick={() => {
                setQuote(null);
                key.current = null;
              }}
            >
              Edit trip
            </button>
          )}
          {active.data?.ride && (
            <Notice type="info">
              You have an active ride.{" "}
              <Link to={"/passenger/rides/" + active.data.ride.id}>
                Open current ride
              </Link>
            </Notice>
          )}
          {active.error && <Notice>{active.error}</Notice>}
          {!profile.emailVerified && (
            <Notice type="info">
              <Link to="/passenger/security">Verify your email</Link> before
              requesting a ride.
            </Notice>
          )}
          <div className="booking-points compact-booking-points">
            <div className="booking-search-row">
              <LocationSearch
                label="Pickup location"
                value={pickup}
                onChange={setPickup}
                near={destination}
                disabled={busy}
              />
              <button
                type="button"
                className="icon-button location-map-button"
                aria-label="Choose pickup on map"
                disabled={busy}
                onClick={() => setEditing("pickup")}
              >
                <MapPin size={18} />
              </button>
            </div>
            <div className="booking-search-row">
              <LocationSearch
                label="Destination"
                value={destination}
                onChange={setDestination}
                near={pickup}
                disabled={busy}
              />
              <button
                type="button"
                className="icon-button location-map-button"
                aria-label="Choose destination on map"
                disabled={busy}
                onClick={() => setEditing("destination")}
              >
                <Square size={17} />
              </button>
            </div>
            <button
              className="swap-button icon-button"
              type="button"
              aria-label="Swap pickup and destination"
              disabled={busy || !pickup || !destination}
              onClick={() => {
                setPickup(destination);
                setDestination(pickup);
              }}
            >
              <ArrowDownUp size={15} />
            </button>
          </div>
          <div className="pickup-now">
            <Clock3 size={21} />
            <span>Pickup now</span>
            <small>Demo</small>
          </div>
          <div className="rider-trip-options">
            <span>
              <UserRound size={17} />
              For me
            </span>
            <label>
              <Users size={16} />
              <span className="sr-only">Passengers</span>
              <select
                aria-label="Passengers"
                value={passengers}
                disabled={busy}
                onChange={(e) => setPassengers(Number(e.target.value))}
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "rider" : "riders"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {places.length > 0 && (
            <label className="field saved-place-select">
              Saved destination
              <select
                value=""
                disabled={busy}
                onChange={(e) => {
                  const p = places.find((p) => p.id === e.target.value);
                  if (p)
                    setDestination({
                      label: p.address,
                      latitude: p.latitude,
                      longitude: p.longitude,
                    });
                }}
              >
                <option value="">Choose a saved place</option>
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {error && <Notice>{error}</Notice>}
          <Button
            aria-label="Get fare estimate"
            busy={busy}
            disabled={
              !profile.emailVerified ||
              !pickup ||
              !destination ||
              Boolean(active.data?.ride)
            }
          >
            {quote ? "Update search" : "Search"}
          </Button>
        </form>
        <p className="rider-demo-note">
          <ShieldCheck size={14} />
          Ride simulator. No real trips or charges.
        </p>
      </div>
      {quote && (
        <section className="ride-selection" aria-label="Ride options">
          <div className="ride-selection-scroll">
            <h2>Choose a ride</h2>
            <p className="selection-subtitle">
              A ride for your everyday plans.
            </p>
            <h3>Recommended for you</h3>
            <div
              className="selected-ride-option"
              role="group"
              aria-label="Selected ride: UberX"
            >
              <span className="ride-car-art">
                <CarFront size={58} strokeWidth={1.25} />
              </span>
              <div>
                <h3>
                  UberX{" "}
                  <span>
                    <Users size={13} />
                    {passengers}
                  </span>
                </h3>
                <p>
                  About {quote.fare.durationMinutes} min ·{" "}
                  {quote.fare.distanceKm} km
                </p>
                <small>Comfortable rides for up to 4</small>
              </div>
              <strong>{money(quote.fare.total)}</strong>
            </div>
            {quote.fare.surgeMultiplier > 1 && (
              <Notice type="info">
                Higher demand nearby · {quote.fare.surgeMultiplier}× demo
                pricing.
              </Notice>
            )}
            {quote.fare.market?.availability === "no_drivers" && (
              <Notice type="info">
                No available demo drivers nearby. Your request may not find a
                match.
              </Notice>
            )}
            <details className="fare-disclosure">
              <summary>Fare details</summary>
              <FareDetails fare={quote.fare} />
            </details>
            <p className="quote-expiry">
              <Clock3 size={15} />
              {expired
                ? "Quote expired. Search again for a new estimate."
                : "Price valid for " +
                  Math.max(
                    0,
                    Math.ceil((Date.parse(quote.expiresAt) - now) / 60000),
                  ) +
                  " min"}
            </p>
            <p className="selection-disclaimer">
              {quote.fare.routeSource === "google"
                ? "Fare based on driving distance and estimated time, without live traffic."
                : "Demo fare uses approximate distance and time. The Google route is a preview."}
            </p>
          </div>
          <div className="ride-request-bar">
            <Link to="/passenger/payments" className="payment-method-link">
              <Wallet size={21} />
              <span>Demo payment</span>
              <ChevronRight size={16} />
            </Link>
            <Button
              busy={busy}
              disabled={expired || Boolean(active.data?.ride)}
              onClick={request}
            >
              Request UberX
            </Button>
          </div>
        </section>
      )}
      <div className="rider-map">
        <Suspense
          fallback={
            <div className="route-map map-placeholder">Loading map…</div>
          }
        >
          <RouteMap
            pickup={pickup}
            destination={destination}
            route={quote?.route}
          />
        </Suspense>
      </div>
      {editing && (
        <LocationDialog
          key={editing}
          title={editing === "pickup" ? "Choose pickup" : "Choose destination"}
          location={editing === "pickup" ? pickup : destination}
          onClose={() => setEditing(null)}
          onSave={editing === "pickup" ? setPickup : setDestination}
        />
      )}
    </section>
  );
}
