import { useEffect, useState } from "react";
import {
  Mail,
  Phone,
  UserRound,
  ChevronRight,
  CircleCheck,
} from "lucide-react";
import { Link } from "react-router-dom";
import { usePassenger } from "../../components/layout/PassengerLayout";
import { saveProfile } from "../../services/user.api";
import Input from "../../components/common/Input";
import Button from "../../components/common/Button";
import Notice from "../../components/common/Notice";
import Modal from "../../components/common/Modal";
export default function Profile() {
  const { profile, setProfile } = usePassenger();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(profile.name),
    [phone, setPhone] = useState(profile.phone),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  useEffect(() => {
    setName(profile.name);
    setPhone(profile.phone);
  }, [profile.name, profile.phone]);
  const dirty = name.trim() !== profile.name || phone.trim() !== profile.phone;
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const result = await saveProfile({
        name: name.trim(),
        phone: phone.trim(),
        version: profile.version,
      });
      setProfile((p) => ({ ...p, ...result.profile }));
      setSaved(true);
      setEditing(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function edit() {
    setName(profile.name);
    setPhone(profile.phone);
    setError("");
    setSaved(false);
    setEditing(true);
  }
  return (
    <section className="settings-page">
      <h1>Personal info</h1>
      <div className="settings-avatar">
        <div className="account-large-avatar">
          <UserRound size={39} />
        </div>
      </div>
      {saved && <Notice type="success">Your details have been saved.</Notice>}
      <button className="settings-row" onClick={edit}>
        <div>
          <strong>Name</strong>
          <p>{profile.name}</p>
        </div>
        <ChevronRight size={21} />
      </button>
      <button className="settings-row" onClick={edit}>
        <div>
          <strong>Phone number</strong>
          <p>
            {profile.phone || "Add a phone number"}
            {profile.phone && <small> · Not verified</small>}
          </p>
        </div>
        <ChevronRight size={21} />
      </button>
      <Link className="settings-row" to="/passenger/security">
        <div>
          <strong>Email</strong>
          <p>
            {profile.email}{" "}
            {profile.emailVerified && (
              <CircleCheck size={15} aria-label="Verified" />
            )}
          </p>
        </div>
        <ChevronRight size={21} />
      </Link>
      <p className="settings-note">
        Your email is managed by your sign-in account. Phone numbers are not OTP
        verified.
      </p>
      <Modal
        open={editing}
        onOpenChange={setEditing}
        title="Edit personal info"
        description="Keep your name and contact number up to date."
        busy={busy}
      >
        <form onSubmit={submit} className="details-form">
          <Input
            label="Full name"
            name="name"
            icon={UserRound}
            autoComplete="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
            required
            maxLength={100}
            pattern=".*\S.*"
          />
          <Input
            label="Email address"
            icon={Mail}
            type="email"
            value={profile.email}
            readOnly
            hint="Your email is managed by your sign-in account."
          />
          <Input
            label="Phone number (optional)"
            icon={Phone}
            type="tel"
            name="phone"
            autoComplete="tel"
            placeholder="+919876543210"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setSaved(false);
            }}
            pattern="^$|^\+[1-9][0-9]{7,14}$"
            maxLength={16}
            hint="Include the country code, with no spaces. This number is not verified."
          />
          {error && <Notice>{error}</Notice>}
          {saved && (
            <Notice type="success">Your details have been saved.</Notice>
          )}
          <div className="form-actions">
            <Button busy={busy} disabled={!dirty}>
              Save changes
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
