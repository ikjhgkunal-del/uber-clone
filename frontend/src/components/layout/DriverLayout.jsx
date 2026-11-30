import {
  DriverRequestProvider,
  DriverSoundToggle,
} from "../common/DriverRequests";
import WorkspaceHeader, {
  AccountNavigation,
  accountPage,
} from "./WorkspaceHeader";
import "../../styles/notifications.css";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { Outlet, useLocation } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  getDriverProfile,
  getVehicles,
  getVehicleTypes,
  getAvailability,
  driverHeartbeat,
  setDriverAvailability,
} from "../../services/driver.api";
import Notice from "../common/Notice";
import "../../styles/account.css";
import "../../styles/driver.css";
const DriverContext = createContext(null);
export const useDriver = () => useContext(DriverContext);
export default function DriverLayout() {
  const { session, logout } = useAuth();
  const { pathname } = useLocation();
  const account = accountPage(pathname);
  const mapPage = pathname === "/driver" || pathname === "/driver/requests";
  const [profile, setProfile] = useState(null),
    [vehicles, setVehicles] = useState([]),
    [vehicleTypes, setVehicleTypes] = useState([]),
    [availability, setAvailability] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [presenceError, setPresenceError] = useState(""),
    [leaving, setLeaving] = useState(false);
  const alive = useRef(true),
    beating = useRef(false);
  const refresh = useCallback(async () => {
    const [p, v, a, t] = await Promise.all([
      getDriverProfile(),
      getVehicles(),
      getAvailability(),
      getVehicleTypes(),
    ]);
    if (alive.current) {
      setProfile(p.profile);
      setVehicles(v.vehicles);
      setVehicleTypes(t.vehicleTypes);
      setAvailability(a.availability);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    refresh()
      .catch((e) => {
        if (alive.current) setError(e.message);
      })
      .finally(() => {
        if (alive.current) setLoading(false);
      });
    return () => {
      alive.current = false;
    };
  }, [refresh]);
  // Heartbeats live above routes so navigating within the driver workspace preserves availability.
  useEffect(() => {
    if (!availability?.online) return;
    let cancelled = false;
    async function beat() {
      if (beating.current) return;
      beating.current = true;
      try {
        const a = await driverHeartbeat();
        if (!cancelled) {
          setAvailability(a.availability);
          setPresenceError("");
        }
      } catch (e) {
        if (!cancelled) {
          setPresenceError(e.message);
          try {
            const a = await getAvailability();
            if (!cancelled) setAvailability(a.availability);
          } catch {
            if (Date.now() > Date.parse(availability.expiresAt))
              setAvailability((a) => ({ ...a, online: false }));
          }
        }
      } finally {
        beating.current = false;
      }
    }
    const timer = setInterval(beat, 20000);
    const resume = () => {
      if (document.visibilityState === "visible") void beat();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [availability?.online, availability?.expiresAt]);
  async function retry() {
    setLoading(true);
    setError("");
    try {
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  async function signOut() {
    setLeaving(true);
    try {
      try {
        await setDriverAvailability({ online: false });
      } catch {
        /* An unavailable presence store must never prevent signing out. The lease expires. */
      }
      await logout();
    } catch (e) {
      setPresenceError(e.message);
      setLeaving(false);
    }
  }
  return (
    <DriverRequestProvider availability={availability} refreshDriver={refresh}>
      <div className={"app-workspace" + (account ? " account-workspace" : "")}>
        <WorkspaceHeader
          driver
          name={profile?.name || session.user.name}
          onSignOut={signOut}
          leaving={leaving}
        >
          <DriverSoundToggle />
        </WorkspaceHeader>
        <div
          className={
            "app-workspace-body" + (account ? " with-account-nav" : "")
          }
        >
          {account && <AccountNavigation driver />}
          <main
            className={
              "app-content" +
              (mapPage ? " map-page-content" : "") +
              (account ? " account-page-content" : "")
            }
            id="main-content"
          >
            {loading ? (
              <div className="section-loading" role="status">
                <LoaderCircle size={22} className="icon-spin" />
                Loading your driver account…
              </div>
            ) : error ? (
              <div className="page-intro">
                <h1>Let’s try that again.</h1>
                <Notice>{error}</Notice>
                <button className="button fit-button" onClick={retry}>
                  Retry
                </button>
              </div>
            ) : (
              <DriverContext.Provider
                value={{
                  profile,
                  setProfile,
                  vehicles,
                  vehicleTypes,
                  setVehicles,
                  availability,
                  setAvailability,
                  refresh,
                  presenceError,
                  setPresenceError,
                }}
              >
                {presenceError && (
                  <Notice>
                    {presenceError} Online status expires automatically if
                    updates stop.
                  </Notice>
                )}
                <Outlet context={{ profile }} />
              </DriverContext.Provider>
            )}
          </main>
        </div>
      </div>
    </DriverRequestProvider>
  );
}
