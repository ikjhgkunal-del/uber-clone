import { useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CircleCheck,
  CircleAlert,
  Clock3,
  ReceiptText,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  getPayment,
  getRidePayment,
  retryPayment,
} from "../../services/payment.api";
import usePolling from "../../hooks/usePolling";
import Notice from "./Notice";
import Button from "./Button";
import { money, FareDetails } from "./RideDetails";
import "../../styles/payments.css";
export const methodLabel = (method) =>
  method === "demo_upi" ? "Demo UPI" : "Demo card · 4242";
export const paymentLabel = {
  pending: "Processing",
  succeeded: "Paid in simulator",
  failed: "Payment needs attention",
};
export default function PaymentStatus({ rideId, paymentId, showFare = false }) {
  const { session } = useAuth(),
    customer = session.user.role === "customer",
    root = customer ? "/passenger" : "/driver";
  const load = useCallback(
    () => (paymentId ? getPayment(paymentId) : getRidePayment(rideId)),
    [paymentId, rideId],
  );
  const { data, error, loading, refresh } = usePolling(
    load,
    5000,
    (value) => value?.payment?.status !== "succeeded",
  );
  const p = data?.payment;
  const [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState("");
  const retryKey = useRef(null);
  async function retry() {
    setBusy(true);
    setActionError("");
    if (retryKey.current?.version !== p.version)
      retryKey.current = { version: p.version, key: crypto.randomUUID() };
    try {
      await retryPayment(p.id, p.version, retryKey.current.key);
      await refresh();
    } catch (e) {
      setActionError(e.message);
      void refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  if (loading)
    return (
      <section className="payment-status-card" role="status">
        Loading payment status…
      </section>
    );
  return (
    <section
      className={"payment-status-card " + (p?.status || "pending")}
      aria-label="Trip payment"
    >
      <div className="payment-status-heading">
        {p?.status === "succeeded" ? (
          <CircleCheck size={25} />
        ) : p?.status === "failed" ? (
          <CircleAlert size={25} />
        ) : (
          <Clock3 size={25} />
        )}
        <div>
          <h2>{p ? paymentLabel[p.status] : "Preparing your payment"}</h2>
          <p>
            {p
              ? methodLabel(p.method)
              : "Your completed trip is queued for simulated collection."}
          </p>
        </div>
        {p && <strong>{money(p.amount, p.currency)}</strong>}
      </div>
      {error && <Notice>{error}</Notice>}
      {actionError && <Notice>{actionError}</Notice>}
      {p?.status === "failed" && (
        <p className="payment-explanation">
          The demo provider declined this attempt.{" "}
          {customer
            ? "Choose a successful test outcome in Wallet & payments, then retry."
            : "The passenger can update their demo payment settings and retry."}
        </p>
      )}
      {showFare && p && (
        <>
          <div className="receipt-route">
            <span>Pickup</span>
            <strong>{p.pickupLabel}</strong>
            <span>Destination</span>
            <strong>{p.destinationLabel}</strong>
          </div>
          <FareDetails fare={p.fare} />
        </>
      )}
      <div className="payment-actions">
        {customer && p?.status === "failed" && (
          <>
            <Link
              className="button secondary-button fit-button"
              to="/passenger/payments"
            >
              Payment settings
            </Link>
            <Button busy={busy} className="fit-button" onClick={retry}>
              Retry simulated payment
            </Button>
          </>
        )}
        {customer && p?.status === "succeeded" && (
          <Link
            className="button fit-button"
            to={"/passenger/payments/" + p.id + "/receipt"}
          >
            <ReceiptText size={17} />
            View receipt
          </Link>
        )}
        {p && (
          <Link className="text-button" to={root + "/rides/" + p.rideId}>
            Trip details
          </Link>
        )}
        {(error || !p) && (
          <button
            className="text-button"
            disabled={busy}
            onClick={() => refresh().catch(() => {})}
          >
            <RefreshCw size={16} />
            Check again
          </button>
        )}
      </div>
      <p className="payment-demo-note">
        Simulation only. No real money is collected.{" "}
        {customer
          ? "Never enter real card or UPI details."
          : "The passenger fare is not a driver payout."}
      </p>
      {p?.paidAt && (
        <p className="payment-time">
          Collected in the simulator on{" "}
          {new Date(p.paidAt).toLocaleString("en-IN")}
        </p>
      )}
    </section>
  );
}
