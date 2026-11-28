import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Wallet,
  CreditCard,
  Smartphone,
  ChevronRight,
  ReceiptText,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  getPaymentPreferences,
  savePaymentPreferences,
  getPaymentHistory,
} from "../../services/payment.api";
import usePolling from "../../hooks/usePolling";
import Notice from "../../components/common/Notice";
import Button from "../../components/common/Button";
import { money } from "../../components/common/RideDetails";
import {
  methodLabel,
  paymentLabel,
} from "../../components/common/PaymentStatus";
import "../../styles/payments.css";
function Preferences({ preferences, onSaved }) {
  const [method, setMethod] = useState(preferences.method),
    [scenario, setScenario] = useState(preferences.scenario),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  useEffect(() => {
    setMethod(preferences.method);
    setScenario(preferences.scenario);
  }, [preferences.version]);
  const dirty =
    method !== preferences.method || scenario !== preferences.scenario;
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await savePaymentPreferences({
        method,
        scenario,
        version: preferences.version,
      });
      await onSaved();
      setMessage(
        "Demo payment settings saved. New collections and retries will use these settings.",
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="payment-preferences" onSubmit={save}>
      <div className="section-heading">
        <h2>Payment method</h2>
        <span className="demo-label">SIMULATOR</span>
      </div>
      <div className="payment-method-grid">
        {[
          ["demo_card", CreditCard, "Demo card", "Test card ending in 4242"],
          ["demo_upi", Smartphone, "Demo UPI", "No real UPI ID required"],
        ].map(([value, Icon, title, subtitle]) => (
          <button
            className={"payment-method " + (method === value ? "selected" : "")}
            aria-pressed={method === value}
            key={value}
            type="button"
            disabled={busy}
            onClick={() => {
              setMethod(value);
              setMessage("");
            }}
          >
            <Icon size={27} />
            <strong>{title}</strong>
            <span>{subtitle}</span>
          </button>
        ))}
      </div>
      <div className="payment-test-controls">
        <label className="field">
          Payment test outcome
          <select
            aria-label="Payment test outcome"
            value={scenario}
            disabled={busy}
            onChange={(e) => {
              setScenario(e.target.value);
              setMessage("");
            }}
          >
            <option value="success">Approve the simulated payment</option>
            <option value="decline">Decline the simulated payment</option>
          </select>
        </label>
        <p>
          Use decline to try the recovery flow. Changing this setting never
          re-charges a successful trip.
        </p>
      </div>
      {error && <Notice>{error}</Notice>}
      {message && <Notice type="success">{message}</Notice>}
      <Button className="fit-button" busy={busy} disabled={!dirty}>
        Save payment settings
      </Button>
    </form>
  );
}
export default function Payments() {
  const { session } = useAuth(),
    customer = session.user.role === "customer",
    root = customer ? "/passenger" : "/driver";
  const load = useCallback(async () => {
    const history = await getPaymentHistory();
    return { ...history, ...(customer ? await getPaymentPreferences() : {}) };
  }, [customer]);
  const { data, error, loading, refresh } = usePolling(load, 15000);
  const [extra, setExtra] = useState([]),
    [cursor, setCursor] = useState(undefined),
    [busy, setBusy] = useState(false),
    [moreError, setMoreError] = useState("");
  const payments = [...(data?.payments ?? []), ...extra].filter(
      (p, i, all) => all.findIndex((v) => v.id === p.id) === i,
    ),
    next = cursor === undefined ? data?.nextCursor : cursor;
  async function more() {
    setBusy(true);
    setMoreError("");
    try {
      const result = await getPaymentHistory(next);
      setExtra((old) => [...old, ...result.payments]);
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
        <p className="eyebrow">{customer ? "YOUR WALLET" : "TRIP PAYMENTS"}</p>
        <h1>{customer ? "Wallet & payments" : "Trip payments"}</h1>
        <p>
          {customer
            ? "Manage demo payment methods and receipts."
            : "See passenger collection status for your completed trips."}
        </p>
      </div>
      <div className="wallet-banner">
        <div>
          <span className="banner-kicker">UBER CLONE SIMULATOR</span>
          <h2>
            {customer
              ? "A simpler way to finish your ride."
              : "Every completed trip, accounted for."}
          </h2>
          <p>
            {customer
              ? "Completed rides are collected automatically using your selected demo method."
              : "These are passenger fare collections. Driver payouts and commissions are not modeled."}
          </p>
        </div>
        <Wallet size={84} strokeWidth={1.2} />
      </div>
      {error && <Notice>{error}</Notice>}
      {loading ? (
        <div className="section-loading">Loading payments…</div>
      ) : !data ? (
        <button
          className="button fit-button"
          onClick={() => refresh().catch(() => {})}
        >
          Retry loading payments
        </button>
      ) : (
        <>
          {customer && data?.preferences && (
            <Preferences preferences={data.preferences} onSaved={refresh} />
          )}
          <div className="section-heading">
            <h2>Payment activity</h2>
            <span className="demo-label">NO REAL CHARGES</span>
          </div>
          {payments.length ? (
            <div className="payment-list">
              {payments.map((p) => (
                <Link
                  className="payment-history-card"
                  to={root + "/payments/" + p.id}
                  key={p.id}
                >
                  <span className="tile-icon">
                    <ReceiptText size={23} />
                  </span>
                  <div>
                    <strong>{p.destinationLabel}</strong>
                    <p>
                      {new Date(p.completedAt).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}{" "}
                      · {methodLabel(p.method)}
                    </p>
                    <span className={"payment-badge " + p.status}>
                      {paymentLabel[p.status]}
                    </span>
                  </div>
                  <strong>{money(p.amount, p.currency)}</strong>
                  <ChevronRight size={18} />
                </Link>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <ReceiptText size={42} />
              <h2>No payments yet</h2>
              <p>Completed rides and their payment status will appear here.</p>
              <Link
                className="button fit-button"
                to={customer ? "/passenger/book" : "/driver/requests"}
              >
                {customer ? "Book a ride" : "View requests"}
              </Link>
            </div>
          )}
          {moreError && <Notice>{moreError}</Notice>}
          {next && (
            <Button busy={busy} className="fit-button load-more" onClick={more}>
              Load more payments
            </Button>
          )}
        </>
      )}
      <div className="subtle-callout">
        <ShieldCheck size={24} />
        <div>
          <strong>Built for safe simulation</strong>
          <p>
            No card numbers, CVVs, UPI IDs or banking credentials are stored.
            Payment records use the fare agreed when the ride was booked.
          </p>
        </div>
      </div>
    </>
  );
}
