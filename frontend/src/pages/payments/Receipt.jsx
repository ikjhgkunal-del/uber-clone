import { useCallback } from "react";
import { Link, useParams } from "react-router-dom";
import { Printer, Download, ArrowLeft, CircleCheck } from "lucide-react";
import { getReceipt } from "../../services/payment.api";
import usePolling from "../../hooks/usePolling";
import Notice from "../../components/common/Notice";
import { UberLogo } from "../../components/common/BrandLogos";
import { money, FareDetails } from "../../components/common/RideDetails";
import { methodLabel } from "../../components/common/PaymentStatus";
import "../../styles/payments.css";
export default function Receipt() {
  const { id } = useParams();
  const load = useCallback(() => getReceipt(id), [id]);
  const { data, error, loading } = usePolling(load, 30000, () => false);
  const receipt = data?.receipt;
  function download() {
    const r = receipt;
    const text = [
      "UBER CLONE — SIMULATION RECEIPT",
      r.receiptNumber,
      "Paid in simulator: " + new Date(r.paidAt).toLocaleString("en-IN"),
      "Ride: " + r.rideId,
      "Pickup: " + r.pickupLabel,
      "Destination: " + r.destinationLabel,
      "Method: " + methodLabel(r.method),
      ...[
        ["base", "Base fare"],
        ["distance", "Distance"],
        ["time", "Time"],
        ["surgeAmount", "Demand adjustment"],
        ["minimumAdjustment", "Minimum adjustment"],
        ["bookingFee", "Booking fee"],
        ["tolls", "Tolls"],
        ["surcharge", "Surcharges"],
        ["tax", "Demo tax"],
      ]
        .filter(([key]) => (r.fare[key] ?? 0) > 0)
        .map(([key, label]) => label + ": " + money(r.fare[key], r.currency)),
      "Total: " + money(r.amount, r.currency),
      "Pricing: " + r.fare.pricingVersion,
      r.notice,
    ].join("\n");
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = r.receiptNumber + ".txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  return (
    <>
      <div className="page-intro receipt-intro">
        <p className="eyebrow">YOUR RECEIPT</p>
        <h1>Thanks for riding.</h1>
        <p>A receipt for your simulated journey.</p>
      </div>
      {error && <Notice>{error}</Notice>}
      {loading && <div className="section-loading">Loading receipt…</div>}
      {receipt && (
        <>
          <article className="receipt-sheet">
            <div className="receipt-brand">
              <UberLogo />
              <span>CLONE · RIDE SIMULATOR</span>
            </div>
            <div className="receipt-total">
              <span>Total paid in simulator</span>
              <h2>{money(receipt.amount, receipt.currency)}</h2>
              <span className="payment-badge succeeded">
                <CircleCheck size={15} />
                Simulation approved
              </span>
            </div>
            <dl className="receipt-metadata">
              <div>
                <dt>Receipt</dt>
                <dd>{receipt.receiptNumber}</dd>
              </div>
              <div>
                <dt>Collected</dt>
                <dd>{new Date(receipt.paidAt).toLocaleString("en-IN")}</dd>
              </div>
              <div>
                <dt>Payment method</dt>
                <dd>{methodLabel(receipt.method)}</dd>
              </div>
              <div>
                <dt>Ride ID</dt>
                <dd>{receipt.rideId}</dd>
              </div>
            </dl>
            <div className="receipt-route">
              <span>Pickup</span>
              <strong>{receipt.pickupLabel}</strong>
              <span>Destination</span>
              <strong>{receipt.destinationLabel}</strong>
            </div>
            <FareDetails fare={receipt.fare} />
            <p className="payment-demo-note">{receipt.notice}</p>
          </article>
          <div className="receipt-actions">
            <button
              className="button fit-button"
              onClick={() => window.print()}
            >
              <Printer size={17} />
              Print receipt
            </button>
            <button
              className="button secondary-button fit-button"
              onClick={download}
            >
              <Download size={17} />
              Download receipt
            </button>
            <Link className="text-button" to="/passenger/payments">
              <ArrowLeft size={16} />
              Back to payments
            </Link>
          </div>
        </>
      )}
    </>
  );
}
