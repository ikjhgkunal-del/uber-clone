import WorkspaceHeader, {
  AccountNavigation,
  accountPage,
} from "./WorkspaceHeader";
import "../../styles/notifications.css";
import { createContext, useContext, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { getProfile, getPlaces, getPreferences } from "../../services/user.api";
import Notice from "../common/Notice";
import "../../styles/account.css";
const PassengerContext = createContext(null);
export const usePassenger = () => useContext(PassengerContext);
export default function PassengerLayout() {
  const { session, logout } = useAuth();
  const { pathname } = useLocation();
  const account = accountPage(pathname);
  const mapPage =
    pathname === "/passenger" ||
    pathname === "/passenger/book" ||
    /^\/passenger\/rides(?:\/|$)/.test(pathname);
  const [profile, setProfile] = useState(null),
    [places, setPlaces] = useState([]),
    [preferences, setPreferences] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [leaving, setLeaving] = useState(false);
  async function load() {
    setLoading(true);
    setError("");
    try {
      const [p, l, s] = await Promise.all([
        getProfile(),
        getPlaces(),
        getPreferences(),
      ]);
      setProfile(p.profile);
      setPlaces(l.places);
      setPreferences(s.preferences);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    let mounted = true;
    Promise.all([getProfile(), getPlaces(), getPreferences()])
      .then(([p, l, s]) => {
        if (mounted) {
          setProfile(p.profile);
          setPlaces(l.places);
          setPreferences(s.preferences);
        }
      })
      .catch((e) => {
        if (mounted) setError(e.message);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);
  async function signOut() {
    setLeaving(true);
    try {
      await logout();
    } catch (e) {
      setError(e.message);
      setLeaving(false);
    }
  }
  return (
    <div className={"app-workspace" + (account ? " account-workspace" : "")}>
      <WorkspaceHeader
        name={profile?.name || session.user.name}
        onSignOut={signOut}
        leaving={leaving}
      />
      <div
        className={"app-workspace-body" + (account ? " with-account-nav" : "")}
      >
        {account && <AccountNavigation />}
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
              Loading your profile…
            </div>
          ) : error ? (
            <div className="page-intro">
              <h1>Let’s try that again.</h1>
              <Notice>{error}</Notice>
              <button className="button fit-button" onClick={load}>
                Retry
              </button>
            </div>
          ) : (
            <PassengerContext.Provider
              value={{
                profile,
                setProfile,
                places,
                setPlaces,
                preferences,
                setPreferences,
              }}
            >
              <Outlet context={{ profile }} />
            </PassengerContext.Provider>
          )}
        </main>
      </div>
    </div>
  );
}
