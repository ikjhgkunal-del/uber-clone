import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { History, ChevronRight } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { getRideHistory } from "../../services/ride.api";
import usePolling from "../../hooks/usePolling";
import Notice from "./Notice";
import Button from "./Button";
import { money, statusLabel } from "./RideDetails";
import "../../styles/rides.css";
export default function RideHistory() {
  const { session } = useAuth(),
    role = session.user.role === "driver" ? "driver" : "passenger";
  const load = useCallback(() => getRideHistory(), []);
  const { data, error, loading } = usePolling(load, 30000);
  const [extra, setExtra] = useState([]),
    [cursor, setCursor] = useState(undefined),
    [busy, setBusy] = useState(false),
    [moreError, setMoreError] = useState("");
  const rides = [...(data?.rides ?? []), ...extra].filter(
    (r, index, all) => all.findIndex((v) => v.id === r.id) === index,
  );
  const next = cursor === undefined ? data?.nextCursor : cursor;
  async function more() {
    setBusy(true);
    setMoreError("");
    try {
      const result = await getRideHistory(next);
      setExtra((old) => [...old, ...result.rides]);
      setCursor(result.nextCursor);
    } catch (e) {
      setMoreError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-intro">
        <p className="eyebrow">YOUR ACTIVITY</p>
        <h1>Ride history</h1>
        <p>Your completed, cancelled and unmatched simulated trips.</p>
      </div>
      {error && <Notice>{error}</Notice>}
      {moreError && <Notice>{moreError}</Notice>}
      {loading ? (
        <div className="section-loading">Loading rides…</div>
      ) : !rides.length ? (
        <div className="empty-state">
          <History size={45} />
          <h2>Your journeys start here</h2>
          <p>Finished rides will appear here automatically.</p>
          <Link
            className="button fit-button"
            to={role === "driver" ? "/driver/requests" : "/passenger/book"}
          >
            {role === "driver" ? "View requests" : "Book a ride"}
          </Link>
        </div>
      ) : (
        <div className="ride-history-list">
          {rides.map((ride) => (
            <Link
              className="history-card"
              to={"/" + role + "/rides/" + ride.id}
              key={ride.id}
            >
              <span className="tile-icon">
                <History size={23} />
              </span>
              <div>
                <strong>{ride.destination.label}</strong>
                <p>
                  {new Date(ride.createdAt).toLocaleString("en-IN", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </p>
                <span className={"ride-state " + ride.status}>
                  {statusLabel[ride.status]}
                </span>
              </div>
              <div className="history-fare">
                <strong>{money(ride.fare.total)}</strong>
                <small>
                  {ride.status === "completed"
                    ? "Simulated total"
                    : "Not charged"}
                </small>
              </div>
              <ChevronRight size={19} />
            </Link>
          ))}
        </div>
      )}
      {next && (
        <Button className="fit-button load-more" busy={busy} onClick={more}>
          Load more rides
        </Button>
      )}
      <p className="muted-caption">
        All fares and collections are simulated. No real money or driver payouts
        are processed.
      </p>
    </>
  );
}
