import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useNavigate } from "react-router-dom";
import { X, Users, Volume2, VolumeX, CarFront, Clock3 } from "lucide-react";
import {
  getActiveRide,
  getRideOffers,
  acceptRide,
  declineOffer,
} from "../../services/ride.api";
import { subscribeRide } from "../../services/socket";
import usePolling from "../../hooks/usePolling";
import { TripPoints, money } from "./RideDetails";
import Notice from "./Notice";
import cueUrl from "../../assets/ride-request.wav";
import "../../styles/driver-requests.css";

const RequestsContext = createContext(null);
export const useDriverRequests = () => useContext(RequestsContext);
export function DriverRequestProvider({
  availability,
  refreshDriver,
  children,
}) {
  const enabled = Boolean(availability?.online && !availability?.activeRideId);
  const load = useCallback(async () => {
    if (!enabled) return { ride: null, offers: [] };
    const [a, o] = await Promise.all([getActiveRide(), getRideOffers()]);
    return { ride: a.ride, offers: o.offers };
  }, [enabled]);
  const { data, error, loading, refresh, receive } = usePolling(
    load,
    4000,
    () => enabled,
  );
  const [liveStatus, setLiveStatus] = useState("connecting");
  useEffect(() => {
    if (!enabled) return;
    return subscribeRide({
      onStatus: setLiveStatus,
      onSnapshot: (s) =>
        receive({ ride: s.trip.ride, offers: s.offers?.offers ?? [] }),
    });
  }, [enabled, receive]);
  const [now, setNow] = useState(Date.now()),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState("");
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const audio = useRef(null),
    audioType = useRef(null),
    sounded = useRef(new Set()),
    handling = useRef(false),
    mounted = useRef(true);
  const navigate = useNavigate();
  useEffect(() => {
    mounted.current = true;
    import("howler")
      .then((module) => {
        if (mounted.current) {
          audioType.current = module.Howl || module.default.Howl;
          setAudioReady(true);
        }
      })
      .catch(() => {});
    return () => {
      mounted.current = false;
      audio.current?.unload();
      audio.current = null;
    };
  }, []);
  const offer =
    enabled && !data?.ride
      ? data?.offers?.find((o) => Date.parse(o.offerExpiresAt) > now)
      : null;
  useEffect(() => {
    if (!offer) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [offer?.offerId]);
  useEffect(() => {
    if (!offer || !soundEnabled || sounded.current.has(offer.offerId)) return;
    sounded.current.add(offer.offerId);
    // Bound deduplication memory over long driver sessions.
    if (sounded.current.size > 100)
      sounded.current.delete(sounded.current.values().next().value);
    audio.current?.play();
    return () => audio.current?.stop();
  }, [offer?.offerId, soundEnabled]);
  function toggleSound() {
    if (!audioType.current) return;
    if (soundEnabled) {
      audio.current?.stop();
      setSoundEnabled(false);
      return;
    }
    if (!audio.current)
      audio.current = new audioType.current({
        src: [cueUrl],
        volume: 0.35,
        preload: true,
        onplayerror: () => {
          if (mounted.current) setSoundEnabled(false);
        },
        onloaderror: () => {
          audio.current?.unload();
          audio.current = null;
          if (mounted.current) setSoundEnabled(false);
        },
      });
    // A user gesture unlocks browser audio. The first short cue confirms the choice.
    audio.current.play();
    if (offer) sounded.current.add(offer.offerId);
    setSoundEnabled(true);
  }
  async function answer(accept) {
    if (!offer || handling.current) return;
    if (Date.parse(offer.offerExpiresAt) <= Date.now()) {
      setNow(Date.now());
      void refresh().catch(() => {});
      return;
    }
    handling.current = true;
    setBusy(true);
    setActionError("");
    audio.current?.stop();
    try {
      if (accept) {
        const { ride } = await acceptRide(offer.id);
        if (mounted.current) {
          receive({ ride, offers: [] });
          navigate("/driver/rides/" + ride.id);
        }
        await refreshDriver();
      } else {
        await declineOffer(offer.offerId);
        if (mounted.current)
          receive({
            ride: data?.ride ?? null,
            offers: (data?.offers ?? []).filter(
              (o) => o.offerId !== offer.offerId,
            ),
          });
        await refresh();
      }
    } catch (e) {
      if (mounted.current) setActionError(e.message);
      void refresh().catch(() => {});
    } finally {
      handling.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const seconds = offer
    ? Math.max(0, Math.ceil((Date.parse(offer.offerExpiresAt) - now) / 1000))
    : 0;
  return (
    <RequestsContext.Provider
      value={{
        data,
        error,
        loading,
        refresh,
        liveStatus,
        soundEnabled,
        toggleSound,
        audioReady,
      }}
    >
      {children}
      {actionError && (
        <div className="driver-request-error">
          <Notice>{actionError}</Notice>
          <button className="text-button" onClick={() => setActionError("")}>
            Dismiss
          </button>
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite">
        {offer
          ? "New nearby ride request. Review the fare and trip details."
          : ""}
      </div>
      <Dialog.Root
        open={Boolean(offer && seconds > 0)}
        modal={false}
        onOpenChange={(open) => {
          if (!open && !busy) void answer(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Content
            className="driver-request-popup"
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            onEscapeKeyDown={(e) => {
              if (busy) e.preventDefault();
            }}
          >
            {offer && (
              <>
                <div className="request-card-top">
                  <span>
                    <CarFront size={18} />
                    {offer.fare.rideName ?? "Uber Go"} · Exclusive
                  </span>
                  <button
                    type="button"
                    className="request-close"
                    aria-label="Ignore request"
                    disabled={busy}
                    onClick={() => answer(false)}
                  >
                    <X size={23} />
                  </button>
                </div>
                <Dialog.Title className="request-title">
                  New ride request
                </Dialog.Title>
                <Dialog.Description className="request-description">
                  Nearby pickup · accept before time runs out
                </Dialog.Description>
                <div className="request-fare">
                  <strong>{money(offer.fare.total)}</strong>
                  <span>
                    <Clock3 size={16} />
                    <span aria-live="off">{seconds}s</span>
                  </span>
                </div>
                <p className="request-trip-summary">
                  {offer.fare.durationMinutes} min trip ·{" "}
                  {offer.fare.distanceKm} km · <Users size={14} />
                  {offer.passengers}
                </p>
                <TripPoints
                  pickup={offer.pickup}
                  destination={offer.destination}
                />
                <p className="request-passenger">
                  {offer.passengerName}
                  {offer.preferences?.quietRide
                    ? " · Quiet ride requested"
                    : ""}
                  {offer.preferences?.assistanceNeeded
                    ? " · Assistance requested"
                    : ""}
                </p>
                <div
                  className="request-countdown"
                  role="progressbar"
                  aria-label="Time to accept"
                  aria-valuemin={0}
                  aria-valuemax={20}
                  aria-valuenow={Math.min(20, seconds)}
                >
                  <span
                    style={{ width: Math.min(100, (seconds / 20) * 100) + "%" }}
                  />
                </div>
                <button
                  className="button accept-request-button"
                  disabled={busy || seconds === 0}
                  onClick={() => answer(true)}
                >
                  {busy ? "Updating…" : "Accept ride"}
                </button>
                <p className="request-simulation-note">
                  Simulated passenger fare, not driver earnings.
                </p>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </RequestsContext.Provider>
  );
}
export function DriverSoundToggle() {
  const { soundEnabled, toggleSound, audioReady } = useDriverRequests();
  return (
    <button
      type="button"
      className="header-icon sound-toggle"
      disabled={!audioReady}
      onClick={toggleSound}
      aria-pressed={soundEnabled}
      aria-label={soundEnabled ? "Mute request sound" : "Enable request sound"}
      title={soundEnabled ? "Request sound on" : "Enable request sound"}
    >
      {soundEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
    </button>
  );
}
