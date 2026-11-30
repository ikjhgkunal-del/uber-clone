import { useParams } from "react-router-dom";
import PaymentStatus from "../../components/common/PaymentStatus";
export default function PaymentDetails() {
  const { id } = useParams();
  return (
    <>
      <div className="page-intro">
        <p className="eyebrow">PAYMENT ACTIVITY</p>
        <h1>Payment details</h1>
        <p>View your trip payment details.</p>
      </div>
      <PaymentStatus paymentId={id} showFare />
    </>
  );
}
