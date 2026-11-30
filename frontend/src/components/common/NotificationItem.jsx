import { Link } from "react-router-dom";
import { CarFront, CreditCard, Check, ChevronRight } from "lucide-react";
const rideCopy = {
  "ride.requested": "We’re looking for a nearby driver.",
  "ride.accepted": "Your ride has been accepted. View your trip details.",
  "ride.arrived": "Your driver has reached the pickup point.",
  "ride.in_progress": "Your trip is on its way.",
  "ride.completed": "Your trip is complete. View your trip details.",
  "ride.cancelled": "This ride was cancelled. No cancellation fee was charged.",
  "ride.no_driver": "No driver accepted in time. You can try booking again.",
};
export function notificationBody(n, driver = false) {
  if (driver && n.type === "ride.accepted")
    return "Head to the pickup point when ready.";
  if (driver && n.type === "ride.arrived")
    return "You’ve reached the pickup point. Start the trip when ready.";
  if (driver && n.type === "ride.completed")
    return "Your trip is complete. View the trip and payment details.";
  if (n.type === "payment.succeeded")
    return "This is a simulated payment. View your payment details.";
  if (n.type === "payment.failed")
    return "This is a simulated payment. Review your settings and retry.";
  return rideCopy[n.type] ?? n.body;
}
export function notificationTime(date) {
  const diff = Math.max(0, Date.now() - Date.parse(date));
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return Math.floor(diff / 60000) + "m ago";
  if (diff < 86400000) return Math.floor(diff / 3600000) + "h ago";
  return new Date(date).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
export default function NotificationItem({
  item: n,
  base,
  busy,
  onRead,
  onOpen,
  compact = false,
}) {
  const payment = n.type.startsWith("payment.");
  return (
    <article className={"notification-item " + (!n.readAt ? "unread" : "")}>
      <span className={"notification-icon " + (payment ? "payment" : "")}>
        {payment ? <CreditCard size={18} /> : <CarFront size={18} />}
      </span>
      <div className="notification-content">
        <div className="notification-heading">
          <h2>{n.title}</h2>
          {!n.readAt && <span className="unread-dot" aria-label="Unread" />}
        </div>
        <p>{notificationBody(n, base === "/driver")}</p>
        <time
          dateTime={n.occurredAt}
          title={new Date(n.occurredAt).toLocaleString()}
        >
          {notificationTime(n.occurredAt)}
        </time>
        <div className="notification-actions">
          <Link
            to={
              base +
              "/" +
              (payment ? "payments" : "rides") +
              "/" +
              n.referenceId
            }
            onClick={() => {
              if (!n.readAt) onRead(n.id);
              onOpen?.();
            }}
          >
            View {payment ? "payment" : "trip"}
            <ChevronRight size={13} />
          </Link>
          {!n.readAt && (
            <button
              disabled={busy}
              onClick={() => onRead(n.id)}
              aria-label={compact ? "Mark as read: " + n.title : undefined}
            >
              <Check size={14} />
              {!compact && "Mark as read"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
