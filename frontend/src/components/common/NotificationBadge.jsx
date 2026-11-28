import { useCallback, useEffect } from "react";
import usePolling from "../../hooks/usePolling";
import { getNotifications } from "../../services/notification.api";
const load = () => getNotifications({ unread: true });
export default function NotificationBadge() {
  const { data, refresh } = usePolling(load, 15000);
  const update = useCallback(() => {
    void refresh().catch(() => {});
  }, [refresh]);
  useEffect(() => {
    window.addEventListener("notifications-changed", update);
    return () => window.removeEventListener("notifications-changed", update);
  }, [update]);
  return data?.unreadCount > 0 ? (
    <span
      className="notification-badge"
      aria-label={`${data.unreadCount} unread notifications`}
    >
      {data.unreadCount > 99 ? "99+" : data.unreadCount}
    </span>
  ) : null;
}
