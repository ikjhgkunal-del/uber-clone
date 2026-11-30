import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import * as Popover from "@radix-ui/react-popover";
import { Bell, CheckCheck, ArrowUpRight, X } from "lucide-react";
import usePolling from "../../hooks/usePolling";
import {
  getNotifications,
  readNotification,
  readAllNotifications,
  notifyInboxChanged,
} from "../../services/notification.api";
import NotificationItem from "./NotificationItem";
import "../../styles/notifications.css";
const load = () => getNotifications();
export default function NotificationPopover({ base }) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState("");
  const { pathname } = useLocation();
  const { data, error, loading, refresh } = usePolling(load, 15000);
  const update = useCallback(() => {
    void refresh().catch(() => {});
  }, [refresh]);
  useEffect(() => {
    window.addEventListener("notifications-changed", update);
    return () => window.removeEventListener("notifications-changed", update);
  }, [update]);
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (open) update();
  }, [open, update]);
  async function action(work) {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      await work();
      notifyInboxChanged();
      await refresh();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className="header-icon notification-trigger"
        aria-label="Notifications"
      >
        <Bell size={21} />
        {data?.unreadCount > 0 && (
          <span
            className="notification-badge"
            aria-label={data.unreadCount + " unread notifications"}
          >
            {data.unreadCount > 99 ? "99+" : data.unreadCount}
          </span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="notification-popover"
          align="end"
          sideOffset={12}
          collisionPadding={12}
          aria-label="Recent notifications"
        >
          <div className="notification-popover-heading">
            <div>
              <h2>Notifications</h2>
              <span>{data?.unreadCount ?? 0} unread</span>
            </div>
            <button
              className="icon-button"
              disabled={busy || !data?.unreadCount}
              aria-label="Mark all notifications as read"
              onClick={() =>
                action(() => readAllNotifications(new Date().toISOString()))
              }
            >
              <CheckCheck size={18} />
            </button>
            <Popover.Close
              className="icon-button"
              aria-label="Close notifications"
            >
              <X size={18} />
            </Popover.Close>
          </div>
          <div className="notification-popover-list">
            {(error || actionError) && (
              <div role="alert" className="notification-popover-error">
                {actionError || error}
                <button onClick={update}>Try again</button>
              </div>
            )}
            {loading ? (
              <p className="notification-empty" role="status">
                Loading updates…
              </p>
            ) : !data?.notifications?.length && !error ? (
              <div className="notification-empty">
                <Bell size={28} />
                <h3>You’re all caught up</h3>
                <p>Trip and payment updates will appear here.</p>
              </div>
            ) : (
              data?.notifications
                ?.slice(0, 5)
                .map((n) => (
                  <NotificationItem
                    key={n.id}
                    item={n}
                    base={base}
                    compact
                    busy={busy}
                    onRead={(id) => void action(() => readNotification(id))}
                    onOpen={() => setOpen(false)}
                  />
                ))
            )}
          </div>
          <Link
            to={base + "/notifications"}
            className="notification-popover-footer"
            onClick={() => setOpen(false)}
          >
            Open notification centre
            <ArrowUpRight size={16} />
          </Link>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
