import { Link } from "react-router-dom";
import { ChevronRight, Bell, LockKeyhole } from "lucide-react";
import { useAuth } from "../context/AuthContext";
export default function PrivacySettings() {
  const { session } = useAuth(),
    base = session.user.role === "driver" ? "/driver" : "/passenger";
  return (
    <section className="settings-page">
      <h1>Privacy & data</h1>
      <h2>Privacy</h2>
      <Link className="settings-row" to="/privacy">
        <div>
          <strong>Privacy information</strong>
          <p>See how your account, location and trip data is handled.</p>
        </div>
        <ChevronRight size={20} />
      </Link>
      <Link className="settings-row" to={base + "/notifications"}>
        <div>
          <strong>Communication preferences</strong>
          <p>Manage notifications and optional email updates.</p>
        </div>
        <Bell size={20} />
      </Link>
      <h2>Connected services</h2>
      <div className="settings-row">
        <div>
          <strong>Google Maps</strong>
          <p>
            Address searches, map locations and route previews are processed by
            Google.
          </p>
        </div>
        <LockKeyhole size={20} />
      </div>
      <p className="settings-note">
        Read our <Link to="/privacy">privacy policy</Link> and{" "}
        <Link to="/terms">terms of use</Link> for more information.
      </p>
    </section>
  );
}
