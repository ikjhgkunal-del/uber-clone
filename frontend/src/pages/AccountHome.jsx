import { Link, useOutletContext } from "react-router-dom";
import {
  UserRound,
  ShieldCheck,
  LockKeyhole,
  IdCard,
  ChevronRight,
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
      <h2>Suggestions</h2>
      <Link to={base + "/security"} className="account-checkup">
        <div>
          <h2>Complete your account checkup</h2>
          <p>Review your details and keep your account secure.</p>
          <span className="account-pill">
            Review account <ChevronRight size={17} />
          </span>
        </div>
        <IdCard size={43} />
      </Link>
    </section>
  );
}
