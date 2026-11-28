import { useParams } from "react-router-dom";
import PaymentStatus from "../../components/common/PaymentStatus";
export default function PaymentDetails() {
  const { id } = useParams();
  return (
    <>
      <div className="page-intro">
        <p className="eyebrow">PAYMENT ACTIVITY</p>
        <h1>Payment details</h1>
        <p>A clear view of your simulated trip collection.</p>
      </div>
      <PaymentStatus paymentId={id} showFare />
    </>
  );
}
