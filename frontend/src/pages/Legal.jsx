import { Link } from "react-router-dom";
export default function Legal({ privacy = false }) {
  return (
    <main className="auth-shell">
      <section className="auth-panel">
        <h1>{privacy ? "Privacy" : "Terms of use"}</h1>
        {privacy ? (
          <>
            <p>
              This student simulator stores account details, profiles, saved
              locations, simulated rides, payment records and notifications in
              its application database. Passwords and session credentials are
              stored as hashes where applicable. Payments use demo methods; do
              not enter real financial details.
            </p>
            <p>
              When you use Google sign-in, Google processes your sign-in and
              shares the account information needed to create your session.
              Maps, address search and pin lookup send your searches and
              locations to Google Maps Platform. Configured road routing sends
              pickup and destination coordinates from Ride Service to Google.
              These providers may also process technical information such as
              your IP address.
            </p>
            <p>
              Email verification and recovery messages use the configured mail
              provider. Do not use this development simulator for sensitive
              personal information. Contact the project owner through the
              repository for questions about stored project data.
            </p>
          </>
        ) : (
          <>
            <p>
              This is an independent college project, not Uber’s service. Trips,
              drivers and payments are simulated. No real ride is dispatched and
              no real money is collected. Route and time estimates are for
              demonstrating the application, not navigation or guaranteed
              arrival times.
            </p>
            <p>
              Use test information and your own project credentials. Do not
              submit real card numbers, identity documents or credentials for an
              actual Uber account.
            </p>
            <p>
              Google Maps features are subject to the{" "}
              <a
                href="https://maps.google.com/help/terms_maps/"
                target="_blank"
                rel="noreferrer"
              >
                Google Maps additional terms
              </a>
              .
            </p>
          </>
        )}
        <p>
          See{" "}
          <a
            href="https://policies.google.com/privacy"
            target="_blank"
            rel="noreferrer"
          >
            Google’s Privacy Policy
          </a>{" "}
          for its data practices.
        </p>
        <p>
          <Link to={privacy ? "/terms" : "/privacy"}>
            {privacy ? "Terms of use" : "Privacy"}
          </Link>{" "}
          · <Link to="/login">Back to sign in</Link>
        </p>
      </section>
    </main>
  );
}
