import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronRight,
  CircleCheck,
  CircleAlert,
  ExternalLink,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { changePassword, resendVerification } from "../../services/auth.api";
import { storeSession } from "../../services/api";
import { GoogleLogo } from "../../components/common/BrandLogos";
import Modal from "../../components/common/Modal";
import Notice from "../../components/common/Notice";
import Button from "../../components/common/Button";
import Input from "../../components/common/Input";
export default function Account() {
  const { session } = useAuth(),
    user = session.user,
    navigate = useNavigate();
  const [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  async function run(action) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function update(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (data.get("password") !== data.get("confirm")) {
      setError("Your passwords do not match.");
      return;
    }
    await run(async () => {
      await changePassword({
        currentPassword: data.get("currentPassword"),
        password: data.get("password"),
      });
      storeSession(null);
      navigate("/login?reset=1", { replace: true });
    });
  }
  return (
    <section className="settings-page">
      <h1>Security</h1>
      <h2>Logging in to Uber</h2>
      {error && !editing && <Notice>{error}</Notice>}
      {message && <Notice type="success">{message}</Notice>}
      {user.hasPassword ? (
        <button
          className="settings-row"
          onClick={() => {
            setError("");
            setEditing(true);
          }}
        >
          <div>
            <strong>Password</strong>
            <p>Change your password to keep your account secure.</p>
          </div>
          <ChevronRight size={21} />
        </button>
      ) : (
        <a
          className="settings-row"
          href="https://myaccount.google.com/security"
          target="_blank"
          rel="noreferrer"
        >
          <div>
            <strong>Google sign-in security</strong>
            <p>Your password is managed by Google.</p>
          </div>
          <ExternalLink size={19} />
        </a>
      )}
      <div className="settings-row">
        <div>
          <strong>Email verification</strong>
          <p>
            {user.emailVerified
              ? "Your email address is verified."
              : "Verify your email using the link in your inbox."}
          </p>
        </div>
        {user.emailVerified ? (
          <CircleCheck size={20} className="verified-email" />
        ) : (
          <CircleAlert size={20} />
        )}
      </div>
      {!user.emailVerified && (
        <button
          className="text-button"
          disabled={busy}
          onClick={() =>
            run(async () => setMessage((await resendVerification()).message))
          }
        >
          Resend verification email
        </button>
      )}
      <h2>Connected sign-in</h2>
      <div className="settings-row">
        <div>
          <strong>{user.hasPassword ? "Email and password" : "Google"}</strong>
          <p>
            {user.hasPassword
              ? "You sign in with your email and password."
              : "Connected to your Google account."}
          </p>
        </div>
        {user.hasPassword ? (
          <CircleCheck size={20} />
        ) : (
          <span className="connected-google">
            <GoogleLogo />
          </span>
        )}
      </div>
      <Modal
        open={editing}
        onOpenChange={setEditing}
        title="Change password"
        description="Changing your password signs you out on all devices."
        busy={busy}
      >
        <form onSubmit={update}>
          <Input
            label="Current password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
            maxLength={128}
          />
          <Input
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            hint="At least 12 characters."
          />
          <Input
            label="Confirm new password"
            name="confirm"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
          />
          {error && <Notice>{error}</Notice>}
          <Button busy={busy}>Update password</Button>
        </form>
      </Modal>
    </section>
  );
}
