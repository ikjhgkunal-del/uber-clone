import ActiveTrip from "../../components/common/ActiveTrip";
import { useDriver } from "../../components/layout/DriverLayout";
export default function ActiveRide() {
  const { refresh } = useDriver();
  return <ActiveTrip onDriverChange={refresh} />;
}
