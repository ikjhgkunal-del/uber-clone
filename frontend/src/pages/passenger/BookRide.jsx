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
    <>
      <div className="page-intro">
        <p className="eyebrow">LET’S GO</p>
        <h1>Where to?</h1>
        <p>Plan your next ride. Try it all without leaving your seat.</p>
      </div>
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
      <div className="booking-grid">
        <div>
          <form className="booking-form" onSubmit={estimate}>
            <div className="booking-points">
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
                  <MapPin size={19} />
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
                  <Square size={19} />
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
                <ArrowDownUp size={16} />
              </button>
            </div>
            {places.length > 0 && (
              <label className="field saved-place-select">
                Use a saved destination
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
            <label className="field passenger-select">
              <span>
                <Users size={17} />
                Passengers
              </span>
              <select
                value={passengers}
                disabled={busy}
                onChange={(e) => setPassengers(Number(e.target.value))}
              >
                {[1, 2, 3, 4].map((n) => (
                  <option value={n} key={n}>
                    {n} passenger{n > 1 ? "s" : ""}
                  </option>
                ))}
              </select>
            </label>
            {error && <Notice>{error}</Notice>}
            <Button
              busy={busy}
              disabled={
                !profile.emailVerified ||
                !pickup ||
                !destination ||
                Boolean(active.data?.ride)
              }
            >
              Get fare estimate
            </Button>
          </form>
          {quote && (
            <section className="quote-panel">
              <div className="ride-option">
                <CarFront size={42} strokeWidth={1.4} />
                <div>
                  <h2>
                    UberX <Users size={13} />
                    <small>{passengers}</small>
                  </h2>
                  <p>Everyday rides, simulated.</p>
                </div>
                <strong>{money(quote.fare.total)}</strong>
              </div>
              {quote.fare.surgeMultiplier > 1 && (
                <Notice type="info">
                  Demand is higher nearby. This quote includes{" "}
                  {quote.fare.surgeMultiplier}× demo surge pricing.
                </Notice>
              )}
              {quote.fare.market?.availability === "no_drivers" && (
                <Notice type="info">
                  No available demo drivers are nearby right now. A request may
                  not find a match.
                </Notice>
              )}
              <FareDetails fare={quote.fare} />
              <p className="quote-expiry">
                <Clock3 size={15} />
                {expired
                  ? "Quote expired. Get a fresh estimate."
                  : "Quote valid for " +
                    Math.max(
                      0,
                      Math.ceil((Date.parse(quote.expiresAt) - now) / 60000),
                    ) +
                    " min"}
              </p>
              <Button
                busy={busy}
                disabled={expired || Boolean(active.data?.ride)}
                onClick={request}
              >
                Request UberX
              </Button>
            </section>
          )}
          <p className="muted-caption">
            <ShieldCheck size={15} />
            Demo locations only. No real car is dispatched. No charges.
          </p>
        </div>
        <div className="booking-map">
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
          <p>
            Search for an address or use the pin buttons to choose on the map.
            {quote?.fare.routeSource === "google"
              ? " The fare uses the displayed driving route and estimated travel time, without live traffic."
              : " Get a fare estimate to see the route when road routing is configured. Otherwise, demo distance and time estimates are used."}
          </p>
        </div>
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
    </>
  );
}
