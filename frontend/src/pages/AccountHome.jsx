import { Link, useOutletContext } from "react-router-dom";
import {
  UserRound,
  ShieldCheck,
  LockKeyhole,
  IdCard,
  ChevronRight,
  CarFront,
  MapPin,
  Bell,
  SlidersHorizontal,
  Check,
  Mail,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
export default function AccountHome() {
  const { session } = useAuth(),
    user = session.user,
    base = user.role === "driver" ? "/driver" : "/passenger";
  const { profile } = useOutletContext();
  return (
    <section className="account-home">
      <div className="account-home-identity">
        <div className="account-large-avatar">
          <UserRound size={36} />
        </div>
        <h1>{profile?.name || user.name}</h1>
        <p>{user.email}</p>
        <span className="account-verified">
          <Mail size={13} />
          {user.emailVerified ? "Email verified" : "Email verification needed"}
          {user.emailVerified && <Check size={13} />}
        </span>
      </div>
      <div className="account-shortcuts">
        {[
          ["profile", UserRound, "Personal info"],
          ["security", ShieldCheck, "Security"],
          ["privacy", LockKeyhole, "Privacy & data"],
        ].map(([path, Icon, label]) => (
          <Link to={base + "/" + path} key={path}>
            <Icon size={29} />
            <span>{label}</span>
          </Link>
        ))}
      </div>
      <div className="account-section-heading">
        <h2>Account overview</h2>
        <span>Keep your details up to date</span>
      </div>
      <Link to={base + "/security"} className="account-checkup">
        <div>
          <h2>Complete your account checkup</h2>
          <p>Review your details and keep your account secure.</p>
          <span className="account-pill">
            Review account <ChevronRight size={17} />
          </span>
        </div>
        <IdCard size={32} />
      </Link>
      <div className="account-section-heading">
        <h2>
          {user.role === "driver"
            ? "Driving preferences"
            : "Your ride preferences"}
        </h2>
      </div>
      <div className="account-preference-links">
        {[
          ...(user.role === "driver"
            ? [["vehicles", CarFront, "Vehicles", "Manage your active vehicle"]]
            : [
                [
                  "places",
                  MapPin,
                  "Saved places",
                  "Your favourite destinations",
                ],
                [
                  "preferences",
                  SlidersHorizontal,
                  "Ride preferences",
                  "Make every trip your own",
                ],
              ]),
          [
            "notifications",
            Bell,
            "Notifications",
            "Trip updates and email preferences",
          ],
        ].map(([path, Icon, title, description]) => (
          <Link key={path} to={base + "/" + path}>
            <span className="account-preference-icon">
              <Icon size={19} />
            </span>
            <span>
              <strong>{title}</strong>
              <small>{description}</small>
            </span>
            <ChevronRight size={17} />
          </Link>
        ))}
      </div>
      <div className="account-legal-links">
        <Link to="/privacy">Privacy policy</Link>
        <Link to="/terms">Terms of use</Link>
      </div>
    </section>
  );
}
