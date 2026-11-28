import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  Check,
  CheckCheck,
  CarFront,
  CreditCard,
  Mail,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import usePolling from "../../hooks/usePolling";
import Notice from "../../components/common/Notice";
import {
  getNotifications,
  readNotification,
  readAllNotifications,
  getNotificationPreferences,
  setNotificationPreferences,
  notifyInboxChanged,
} from "../../services/notification.api";
import "../../styles/notifications.css";
export default function Notifications() {
  const { session } = useAuth(),
    base = session.user.role === "driver" ? "/driver" : "/passenger";
  const [unread, setUnread] = useState(false),
    [older, setOlder] = useState([]),
    [cursor, setCursor] = useState(null),
    [paged, setPaged] = useState(false),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState(""),
    [preferences, setPreferences] = useState(null),
    [settingsError, setSettingsError] = useState("");
  const load = useCallback(() => getNotifications({ unread }), [unread]);
  const { data, error, loading, refresh } = usePolling(load, 10000);
  useEffect(() => {
    let active = true;
    getNotificationPreferences()
      .then((r) => {
        if (active) setPreferences(r.preferences);
      })
      .catch((e) => {
        if (active) setSettingsError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    setOlder([]);
    setCursor(null);
    setPaged(false);
  }, [data?.notifications?.[0]?.id]);
  const messages = [...(data?.notifications ?? []), ...older].filter(
    (n, i, a) => a.findIndex((v) => v.id === n.id) === i,
  );
  async function action(work) {
    setBusy(true);
    setActionError("");
    try {
      await work();
      setOlder([]);
      setPaged(false);
      setCursor(null);
      await refresh();
      notifyInboxChanged();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function more() {
    setBusy(true);
    setActionError("");
    try {
      const result = await getNotifications({
        unread,
        cursor: paged ? cursor : data.nextCursor,
      });
      setOlder((old) => [...old, ...result.notifications]);
      setCursor(result.nextCursor);
      setPaged(true);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function filter(value) {
    setUnread(value);
    setOlder([]);
    setCursor(null);
    setPaged(false);
  }
  return (
    <>
      <div className="page-intro">
        <p className="eyebrow">YOUR UPDATES</p>
        <h1>Notifications</h1>
        <p>Trip updates and payment activity, all in one place.</p>
      </div>
      <section className="notification-hero">
        <Bell size={32} />
        <div>
          <h2>Every trip. Every update.</h2>
          <p>
            {data
              ? `${data.unreadCount} unread update${data.unreadCount === 1 ? "" : "s"}`
              : "Checking for updates…"}
          </p>
        </div>
      </section>
      <div className="notification-toolbar">
        <div role="group" aria-label="Filter notifications">
          <button
            className={!unread ? "selected" : ""}
            disabled={busy}
            aria-pressed={!unread}
            onClick={() => filter(false)}
          >
            All
          </button>
          <button
            className={unread ? "selected" : ""}
            disabled={busy}
            aria-pressed={unread}
            onClick={() => filter(true)}
          >
            Unread
          </button>
        </div>
        <button
          className="button secondary-button"
          disabled={busy || !data?.unreadCount}
          onClick={() =>
            action(() => readAllNotifications(new Date().toISOString()))
          }
        >
          <CheckCheck size={16} />
          Mark all as read
        </button>
      </div>
      {(error || actionError) && (
        <Notice>
          {actionError || error}
          <button
            className="button secondary-button"
            onClick={() => void refresh().catch(() => {})}
          >
            Try again
          </button>
        </Notice>
      )}
      {loading ? (
        <p role="status">Loading notifications…</p>
      ) : !messages.length && !error ? (
        <div className="notification-empty">
          <Bell size={44} />
          <h2>{unread ? "All caught up" : "No updates yet"}</h2>
          <p>
            {unread
              ? "You have no unread notifications."
              : "Your ride and simulated payment updates will appear here."}
          </p>
        </div>
      ) : (
        <div className="notification-list">
          {messages.map((n) => (
            <article
              key={n.id}
              className={"notification-item " + (!n.readAt ? "unread" : "")}
            >
              <div className="notification-icon">
                {n.type.startsWith("payment.") ? (
                  <CreditCard size={21} />
                ) : (
                  <CarFront size={21} />
                )}
              </div>
              <div className="notification-content">
                <div className="notification-heading">
                  <h2>{n.title}</h2>
                  {!n.readAt && (
                    <span className="unread-dot" aria-label="Unread" />
                  )}
                </div>
                <p>{n.body}</p>
                <time dateTime={n.occurredAt}>
                  {new Date(n.occurredAt).toLocaleString()}
                </time>
                <div className="notification-actions">
                  <Link
                    to={`${base}/${n.type.startsWith("payment.") ? "payments" : "rides"}/${n.referenceId}`}
                  >
                    View {n.type.startsWith("payment.") ? "payment" : "trip"}
                  </Link>
                  {!n.readAt && (
                    <button
                      disabled={busy}
                      onClick={() => action(() => readNotification(n.id))}
                    >
                      <Check size={15} />
                      Mark as read
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {(paged ? cursor : data?.nextCursor) && (
        <button
          className="button secondary-button"
          disabled={busy}
          onClick={more}
        >
          {busy ? "Loading…" : "Load more"}
        </button>
      )}
      <section className="notification-settings">
        <Mail size={23} />
        <div>
          <h2>Email updates</h2>
          <p>
            In-app updates are always available. Email is optional and uses your
            verified account email.
          </p>
          {settingsError && <Notice>{settingsError}</Notice>}
          {preferences ? (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={preferences.emailEnabled}
                  disabled={
                    busy ||
                    !preferences.emailAvailable ||
                    !session.user.emailVerified
                  }
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    void action(async () => {
                      const result = await setNotificationPreferences(enabled);
                      setPreferences(result.preferences);
                    });
                  }}
                />
                Email me trip and payment updates
              </label>
              {!preferences.emailAvailable && (
                <small>Email delivery is disabled in this environment.</small>
              )}
              {!session.user.emailVerified && (
                <small>
                  Verify your email in Sign-in &amp; security to enable email
                  updates.
                </small>
              )}
            </>
          ) : (
            <p>Email settings are unavailable. Reload to try again.</p>
          )}
        </div>
      </section>
    </>
  );
}
