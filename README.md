# Uber Clone

A simulated ride-hailing application with seven backend services, a React frontend, PostgreSQL, Redis, Kafka and an Nginx API gateway.

## Project conventions

Follow Uber's public web UI as the visual reference throughout the project: black navigation, white surfaces, gray inputs, restrained typography and responsive layouts. Keep the independent simulator identity visible. Implement actual flows rather than decorative controls. Customer is the backend role; passenger is its frontend label. Driver is the other supported role.

Work in small increments. The project owner reviews, commits and pushes changes; do not run Git commits or pushes unless requested.

Every page must adapt to mobile, tablet and desktop viewports. Build fluid layouts with CSS breakpoints based on available space, support portrait and landscape orientations, and prevent unintended horizontal scrolling. Navigation, forms, maps and dialogs must remain usable with touch and keyboard input. Use readable text, accessible labels and adequately sized touch targets. Check each new feature at mobile and desktop sizes before calling it complete. Keep backend APIs independent of the web layout so a future mobile app can reuse them; the current deliverable is a responsive website.

## Start locally

Requirements: Node.js 22+, npm, Git, Docker Desktop with Linux containers.

1. Copy `.env.example` to `.env` if it does not exist. Preserve an existing `.env`.
2. Set a unique `INTERNAL_SERVICE_TOKEN` (random, at least 32 characters), a unique `POSTGRES_PASSWORD`, matching `DATABASE_URL` (`postgres://uber:<URL-encoded-password>@postgres:5432/uber_clone`) and a random `JWT_SECRET` of at least 32 characters. Keep these only in the ignored root `.env`.
3. Run `npm ci` at the root and `npm ci` inside `frontend` for local development.
4. Run `docker compose up -d --build` at the root.
5. Open http://localhost:8080. Local verification and recovery emails appear at http://localhost:8025 (Mailpit); they are not sent to real email addresses.

Auth migrations are versioned and applied automatically at auth startup using a PostgreSQL advisory lock. Existing local data is preserved. The Kafka initializer gives the broker ownership of its named volume, then exits. Kafka itself runs as its unprivileged application user.

For frontend hot reload, run `npm run dev` inside `frontend` and open http://localhost:5173. `/api` is proxied to Nginx. The default email and OAuth return URL is port 8080; change `APP_URL` and `GOOGLE_REDIRECT_URI` consistently if using port 5173 exclusively.

## Authentication

Implemented features:

- Passenger and driver registration with name, normalized unique email and validated passwords.
- Salted scrypt password hashes and timing-safe password verification.
- Staged email/password login, remember-me sessions, password visibility, loading and error states.
- Fifteen-minute access JWTs held only in browser memory.
- Database-backed rotating refresh tokens stored as hashes; an HttpOnly, SameSite cookie retains the browser session.
- Server-side logout revokes the session immediately for this service.
- Email verification and resend; verification status appears on the account page.
- Password recovery via expiring single-use email links. Reset/change password revokes every session for that account.
- Role-protected routes and account views. Auth checks the active database session and account role on protected requests.
- Optional Google OAuth code flow with PKCE, state/nonce checks, server-side ID-token verification and provider-subject identity records.
- Request validation, size limits, rate limits, custom-header/origin CSRF protection, no-store responses and sensitive log redaction.

New accounts may access the account/security screen before verifying their email. Email verification must be required on future booking/driver business endpoints. Passenger profiles now live in the User Service; Driver Service owns simulated driver onboarding and availability.

Google credentials are intentionally empty. A password account with the same email is not silently linked to a Google identity: use the password sign-in for that existing account. Account linking, phone OTP, Apple sign-in, MFA and real driver identity/document verification are not implemented.

## Google sign-in setup

1. Open https://console.cloud.google.com/ and select or create a project for this simulator.
2. Open **Google Auth Platform** (or **APIs & Services → OAuth consent screen**). Configure Branding with your app name and support contact. Use a simulator/project name rather than representing it as the official Uber service.
3. Configure Audience as External when appropriate. While testing, add the Google accounts that will test your app under Test users.
4. In Clients, create an OAuth client with application type **Web application**.
5. Set Authorized JavaScript origins to `http://localhost:8080` (optionally also `http://localhost:5173` for Vite development).
6. Add the exact Authorized redirect URI: `http://localhost:8080/api/auth/google/callback`.
7. Add the generated client ID and client secret to the ignored root `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Set `GOOGLE_REDIRECT_URI` to the exact URI above. Never put the secret in a `VITE_` variable or commit it.
8. Run `docker compose up -d --force-recreate auth-service`. Reload the login page; Continue with Google becomes enabled.
9. Test using an allowed Google test account. The first Google registration uses the role selected on the registration page (login defaults to passenger). Returning accounts keep their existing role.

Reference: https://developers.google.com/identity/protocols/oauth2/web-server

## API routes

All listed paths have `/api/auth` as the gateway prefix. Mutating requests require `X-Requested-With: uber-clone`; requests with an Origin must match `CORS_ORIGIN`.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/register` | Register name/email/password/role |
| POST | `/login` | Login with optional remember flag |
| POST | `/refresh` | Rotate the HttpOnly refresh session |
| POST | `/logout` | Revoke the current browser session |
| GET | `/me` | Fetch the authenticated account |
| POST | `/forgot-password` | Request a reset email; generic response |
| POST | `/reset-password` | Consume reset token and set password |
| POST | `/verify-email` | Consume email verification token |
| POST | `/resend-verification` | Resend to authenticated account |
| POST | `/change-password` | Verify current password and replace it |
| GET | `/access/customer`, `/access/driver` | Exercise role authorization |
| GET | `/config` | Public provider availability, no secrets |
| GET | `/google/start`, `/google/callback` | Google authorization redirect flow |

## Checks

With local PostgreSQL and Mailpit running and the root `.env` configured:

```powershell
npm run build
npm run test:auth
npm run test:auth:gateway
npm run test:user
npm run test:driver
npm run test:ride
npm --prefix frontend run build
npm --prefix frontend run lint
```

Integration tests exercise both roles, duplicate registration, hashing, verification, single-use recovery tokens, password changes, refresh rotation, session revocation/expiry, CSRF rejection and login rate limiting. Test accounts are deleted afterwards. The gateway check requires the running stack at port 8080. Live Google login requires credentials and user interaction; it is not exercised by these tests.

For public deployment, use HTTPS, `COOKIE_SECURE=true`, the deployed origin/redirect URLs, a real SMTP provider and properly restricted database accounts. Current Compose is a local evaluation stack; Mailpit and single-node Kafka are for local use. Do not commit `.env`, tokens, credentials or private keys.

## Lower resource development

The default Compose stack runs PostgreSQL, Redis, Authentication, User, Driver, Ride, Realtime and Notification Services, the static frontend, Nginx and Mailpit. Payment Service and Kafka remain available under the `full` profile. Notification delivery from Payment Service retries while that service is stopped.

```powershell
# Daily passenger/driver development (11 containers)
docker compose up -d
# Full stack when working on ride/event features
docker compose --profile full up -d
# Stop optional services without deleting data
docker compose --profile full stop payment-service kafka
# Stop the project when finished (preserves database volumes)
docker compose --profile full stop
```

Inactive service routes resolve at request time so Nginx can start without those services. They become available when the full profile runs. Node runtime images install only the selected service's production dependencies; TypeScript and development tools stay in the build stage. Kafka uses a small development JVM heap (128–256 MiB); increase it for future load testing.

Build only the component you changed, for example `docker compose up -d --build auth-service`. Avoid rebuilding all services on every edit. Docker images occupy disk; stopping unused containers is the direct way to reduce runtime memory. No volumes need to be deleted.

For WSL memory retained after builds, Docker recommends WSL `autoMemoryReclaim`. A global WSL memory limit affects every WSL distribution; configure it separately after considering other workloads. Do not shut WSL down during an active login or database operation.

## Frontend libraries and assets

Use `lucide-react` for interface icons throughout the project, with named imports so only used icons are bundled. Use consistent SVG sizing/stroke widths and accessible labels on icon buttons. Prefer established libraries for standard behavior, selecting dependencies that fit the feature and resource budget.

Brand marks remain separate from interface icons: the local Uber SVG wordmark is sourced from Simple Icons (`siUber`, installed as a development dependency), and the Google sign-in mark is a reusable multicolor SVG component. Do not use emoji or text arrows in place of UI icons. Maintain the Uber reference layout and reusable components as new pages are implemented.

## Passenger accounts (User Service)

Passengers land at `/passenger` after signing in. Overview, personal details, saved places, ride preferences and security are responsive on desktop and mobile. Saved places support a map or manual latitude/longitude; no device location permission is requested. Preferences are stored and shown to the assigned driver when a ride is requested.

The `users` schema owns `customer_profiles`, `saved_locations` and `customer_preferences` in the local `uber_clone` database. Auth owns identity/email; User Service validates active sessions through Auth's HTTP API and accepts only the customer role. The identity UUID is an external reference, with no cross-service foreign key or direct reads of Auth tables. Profiles initialize idempotently on first access. Versioned migrations run at startup and preserve existing data. Profile/preference versions prevent stale updates; saved-place queries enforce ownership and transactional limits (20 total, one Home and one Work).

All endpoints below use the gateway prefix `/api/users`, a Bearer access token and the same mutation header/origin policy as authentication:

| Method | Path | Purpose |
| --- | --- | --- |
| GET / PUT | `/me` | Read/update display name and optional international phone number |
| GET / POST | `/me/places` | List/create saved places |
| PUT / DELETE | `/me/places/:id` | Edit/remove an owned place |
| GET / PUT | `/me/preferences` | Read/update ride preferences |

Phone numbers are explicitly unverified. Email changes remain outside this component. Radix Dialog supplies modal focus trapping, Escape and accessibility; React Leaflet/Leaflet supplies maps, loaded only when needed. OpenStreetMap attribution is visible, with a tile-request referrer policy supporting its usage policy. `VITE_MAP_TILE_URL` may select another compatible tile provider; production deployments must follow their provider's terms/capacity limits.

`npm run test:user` exercises PostgreSQL persistence, real Auth session introspection, RBAC, ownership, validation, stale versions, CSRF and concurrent saved-place limits using disposable local fixtures. Build Auth first with `npm run build`. The tests require Auth/gateway and local PostgreSQL running; fixtures never send SMTP email.

## Driver accounts (Driver Service)

Drivers land at `/driver` with a setup checklist, driver details, up to three owned vehicles, availability, a simulated location map and account security. Profiles and vehicles persist in the `drivers.driver_profiles` and `drivers.vehicles` tables inside `uber_clone`. The service introspects active sessions through Auth, requires the driver role, enforces ownership on every vehicle operation, and applies versioned migrations at startup. Profile/vehicle updates use optimistic versions. Per-driver PostgreSQL row locks serialize mutations, including the vehicle limit and selecting one active vehicle. Plate identifiers are normalized and unique; deleting an active vehicle requires choosing another before going online.

Going online requires a verified email, an international-format phone number, a simulated license with a valid unexpired date and an active vehicle. These are simulator readiness checks, not real identity/document approval. Use demo details. Drivers must go offline before changing profiles/vehicles. Phone numbers are not OTP verified. There are no real dispatches, earnings or document uploads.

Redis stores only a short-lived online record (`drivers:online:<identity UUID>`) containing the selected vehicle UUID, demo coordinates and last-update time. Each record has a 90-second expiry. The driver workspace renews it every 20 seconds through authenticated heartbeat requests; location updates also renew it. Renewals use Redis `SET XX` so an expired lease cannot be silently resurrected. Closing the page, a lost connection or background browser throttling lets the lease expire; returning after expiry requires going online again. Sign-out attempts to clear presence, then revokes the Auth session even if Redis is unavailable. Other open driver tabs can keep an online lease alive until they sign out/stop heartbeats. An already-written presence record can remain until its short expiry after session revocation; new requests are rejected immediately by Auth.

All paths below use `/api/drivers`, Bearer authentication and the mutation header/origin policy:

| Method | Path | Purpose |
| --- | --- | --- |
| GET / PUT | `/me` | Read/update driver details (PUT requires version) |
| GET / POST | `/me/vehicles` | List/create vehicles (first is automatically active) |
| PUT / DELETE | `/me/vehicles/:id` | Update/remove an owned vehicle (PUT requires version) |
| POST | `/me/vehicles/:id/activate` | Select one active vehicle |
| GET / PUT | `/me/availability` | Read availability/readiness; set online or offline |
| POST | `/me/heartbeat` | Renew a live online lease |
| PUT | `/me/location` | Update demo coordinates while online |

Set availability with `{ "online": true, "latitude": 28.6139, "longitude": 77.209 }` or `{ "online": false }`. Location accepts `{ "latitude": 28.63, "longitude": 77.22 }`. Coordinates are validated server-side. Map interaction never requests GPS permission. Redis is required for safe mutation/availability checks; dependency failures return a retryable error and never bypass eligibility. `/ready` checks PostgreSQL and Redis. PostgreSQL and Redis host ports bind only to `127.0.0.1` for local inspection/tests; application service ports remain internal.

Run `npm run test:driver` with the default stack running after `npm run build`. The disposable local fixtures cover roles, session revocation, ownership, validation, stale updates, unique plates, concurrent vehicle limits/activation, expired licenses, email verification, online/offline transitions, heartbeat expiry, simulated movement, Redis outage and a real Nginx API request. No real SMTP messages are sent. Existing authentication and passenger regression tests should also pass.

## Rides (Ride Service)

Passengers can book at `/passenger/book`, follow a trip at `/passenger/ride` and view history at `/passenger/history`. Drivers receive timed offers at `/driver/requests`, operate a trip at `/driver/ride` and have their own history. An individual trip URL includes its UUID and survives a page reload. The UI uses the existing SVG brand assets, Lucide icons, Radix dialogs and lazy-loaded React Leaflet maps. Realtime Service delivers changed snapshots over WebSockets; HTTP polling every 3–4 seconds remains as recovery while visible. Ended-trip HTTP polling stops.

The Ride Service owns the `rides` schema: `quotes`, `rides`, `offers`, and the transactional event outbox `events`. Passenger identity/name/preferences come through Auth and User HTTP APIs. Availability/vehicles/location come through Driver's authenticated internal APIs. No business service reads another service's database tables. Foreign keys stay within a service's own schema. The local evaluation stack shares one PostgreSQL instance/user; a public production deployment needs separate database credentials, TLS and operational hardening.

### Booking and fare rules

A verified passenger requests a quote for two named map points and 1–4 passengers. Supported trips are 0.2–100 km apart by straight-line distance. Address text is not geocoded: choose its corresponding pin or enter coordinates. Demo New Delhi locations are prefilled; GPS permission is never requested. The dashed map line is illustrative, not a road route.

Quotes expire after five minutes. New quotes use the versioned upfront demo pricing model documented below: estimated time/distance, local supply/demand, a minimum fare, booking fee and configured extras. Existing quotes and rides retain their saved fare snapshots. No real money, driver payouts or cancellation fees are processed.

Booking requires a UUID `Idempotency-Key`. Retrying the same quote/key returns the same ride, including after completion. Reusing a key for a different quote is rejected. Database constraints plus transactions enforce one active ride per passenger and driver. The server computes/stores fare quotes and rejects client-supplied prices. Quote and ride endpoints enforce account ownership.

### Matching and trip lifecycle

The background worker finds online, eligible drivers with enough seats within 10 km, offers to the nearest available candidate, and waits up to 20 seconds. A declined/expired driver is not offered that same request again. The search ends after 90 seconds as `no_driver`; passengers can retry with a new quote. A driver has at most one pending offer. Current local matching scans at most 1,000 online Redis keys and returns up to 20 candidates; production-scale matching should replace this bounded scan with a geospatial index.

Lifecycle: `searching → accepted → arrived → in_progress → completed`; either participant may cancel an active trip. Only the assigned verified driver advances it. Versions reject stale status changes. The driver must be online and within 300 m of the pickup to mark arrival, and within 300 m of the destination to complete. **Move demo car** advances the server-owned simulated position toward the next stop; it does not automatically start or finish a ride. Reloading the page resumes the trip. If the driver's online lease expires, the ride stays assigned; go online again in Availability to move the demo car.

Acceptance reserves the driver through Driver Service before committing the ride. Driver details, vehicle edits and going offline are blocked while assigned. Completion/cancellation sets a durable release-pending flag; the worker retries idempotent releases. Failed acceptance compensates immediately when possible. A reconciliation pass releases orphaned reservations older than 60 seconds, preserving active accepted trips. This handles process crashes between the two service writes without cross-database transactions. History is ownership-filtered and cursor-paginated (20 items).

### API and internal security

All public routes below use `/api/rides`, an active Bearer session and the existing mutation header/origin policy:

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/quotes` | Verified passenger: pickup/destination `{label, latitude, longitude}`, passengers |
| POST | `/` | Book `{quoteId}` with UUID `Idempotency-Key` |
| GET | `/active` | Current account's active ride or null |
| GET | `/history?cursor=<ride UUID>` | Finished/cancelled/unmatched history |
| GET | `/offers` | Verified driver: own pending offer |
| POST | `/offers/:id/decline` | Decline an owned offer |
| POST | `/:id/accept` | Accept a live offer assigned to the driver |
| GET | `/:id` | Participant-only trip details and current demo location |
| POST | `/:id/arrive`, `/:id/start`, `/:id/complete` | Assigned driver; `{version}` |
| POST | `/:id/simulate` | Assigned driver; `{version}`; move toward pickup/destination |
| POST | `/:id/cancel` | Participant; `{version, reason}` |

Driver internal routes provide nearby candidates, snapshots, reservations, releases and simulated movement. They require a separate random `INTERNAL_SERVICE_TOKEN` through `X-Service-Token`, compared using constant-time hashes. The gateway blocks `/api/drivers/internal/*` and `/api/rides/internal/*`. Internal application ports remain unpublished. Never put this token in a `VITE_` variable, repository file or frontend request. A local token has been generated only in the ignored root `.env`; another checkout must generate its own. Internal HTTP is for this isolated local Compose network; deploy with service identity/TLS for a public environment.

### Durable events and optional Kafka

Each lifecycle change writes its event in the same PostgreSQL transaction. Events contain IDs, version, status and simulated amount/currency, without addresses, license numbers or email. `ride.completed` triggers the Payment Service. The default stack leaves Kafka off to save RAM, and keeps events durably pending in the outbox.

To enable local event delivery, run `docker compose --profile full up -d kafka`, set `RIDE_EVENTS_ENABLED=true` in the ignored `.env`, then recreate only Ride Service. Events publish to `ride-events` keyed by ride UUID and include a unique `eventId`. Delivery is **at least once**: consumers must deduplicate by `eventId` and handle versions; marking published after acknowledgement permits a duplicate after a crash. Broker failures leave rows pending for retry and do not undo a ride. Payment Service consumes completion events; Realtime Service supplies snapshot-based push independently; Notification Service independently pulls and acknowledges durable ride/payment outboxes.

### Ride checks

Run `npm run build` then `npm run test:ride` with local PostgreSQL, Redis, Auth/User and gateway running. Tests create disposable accounts with no SMTP sends, run Driver's real HTTP server on an ephemeral loopback port, and use PostgreSQL/Redis rather than mocks. They cover roles/ownership, fare integrity, quote expiry, idempotent concurrent booking, matching/offer expiry and decline, reservations, all trip transitions, movement/distance guards, concurrent cancellation, release/recovery, event uniqueness, cursor isolation, session revocation and gateway internal-route blocking. Fixtures are removed afterwards. Regression commands for Auth, User and Driver remain above.

For a manual two-device demo: sign in as a verified driver, complete setup, go online at a demo point and open Ride requests. In a separate browser profile/device, sign in as a verified passenger and book nearby. Accept, move toward pickup, mark arrival, start, move toward destination and complete. Both accounts then see the trip in history. Use separate browser profiles for simultaneous accounts because refresh cookies are shared between tabs in one profile.

Optional real-broker check: start only Kafka with `docker compose --profile full up -d kafka`, wait for it to become healthy, then run `npm run test:ride:events`. This test creates and deletes its own isolated PostgreSQL database and Kafka topic, verifies delivery with a real consumer, and confirms a failed broker connection leaves the next event unpublished. Stop Kafka afterwards with `docker compose --profile full stop kafka` to return to the lower-memory stack.

## Payment Service

Payment Service owns the `payments` schema: `preferences`, `payments`, immutable `attempts`, the deduplicating `inbox`, and metadata-only `rejected_events`. Default Compose now runs ten containers with Payment Service active and Kafka optional. A completed ride creates one simulated collection; cancelled and unmatched rides do not. Previously completed rides are picked up from the existing completion-event outbox as well.

The passenger selects **Demo card ending 4242** or **Demo UPI** under Wallet & payments. These are test labels, not stored payment credentials. Successful collections generate passenger-only receipts with printable and downloadable copies. A selectable decline scenario exercises failure recovery; change the setting to approve and explicitly retry a failed payment. Already successful payments cannot be charged again. No real payment gateway, card data, CVV, UPI identity, bank account, refund or driver payout is involved. Passenger collection status is visible to the assigned driver, but rider fare is not presented as driver earnings.

Ride Service delivers completion events through a durable HTTP outbox every five seconds. This worker is independent of matching, so payment outages do not block offers. Payment Service fetches the canonical completed-ride snapshot through Ride's authenticated internal API; the browser and Kafka payload cannot choose a charge amount. Event IDs are checked against the canonical completion event. Per-ride transactions, a unique ride/payment constraint, an inbox and idempotency keys prevent duplicate attempts across HTTP delivery, Kafka replay, retries and concurrent requests. A decline is a processed event; replaying delivery never silently retries it. User-requested retry uses a UUID `Idempotency-Key` and the current payment version.

The HTTP outbox remains active in low-memory development. Optional Kafka consumption is enabled with `RIDE_EVENTS_ENABLED=true` and `PAYMENT_EVENTS_ENABLED=true`, with Kafka running. Both transports can operate together safely. The consumer uses a durable group and awaits database commits before acknowledging messages. Transient failures are retried; malformed or permanently rejected events retain only topic/partition/offset, a safe reason and a payload hash, not a copy of potentially sensitive payloads. Broker reconnect attempts do not prevent payment HTTP APIs from starting. Internal payment routes are blocked at Nginx and require the existing separate internal token.

Public API prefix: `/api/payments`. All routes require a live Bearer session; mutations use the shared origin/custom-header policy.

| Method | Path | Purpose |
| --- | --- | --- |
| GET / PUT | `/preferences` | Passenger's demo method, outcome and optimistic version |
| GET | `/history?cursor=<payment UUID>` | Role/ownership-filtered activity, 20 items per page |
| GET | `/rides/:rideId` | Participant's payment or pending delivery state |
| GET | `/:id` | Owned payment details |
| POST | `/:id/retry` | Verified passenger; `{version}` plus UUID idempotency header |
| GET | `/:id/receipt` | Passenger-only receipt after simulated success |

Both `/passenger/payments` and `/driver/payments` are responsive. Completed ride details also show collection status. A receipt is explicitly a simulation receipt, not an official Uber receipt or tax invoice. Frontend payments cannot expose internal credentials.

### Fare model research and implementation

Uber describes an **upfront rider price** using predicted trip time and distance, marketplace conditions and applicable extras. Its surge documentation describes geographic supply/demand imbalance. Its older India explainer also describes upfront fares using expected travel and nearby rider/driver activity. These sources describe the approach, not a universal current INR tariff or a reproducible private pricing algorithm. Driver compensation is separate from the rider price.

Sources checked November 28, 2026:

- [Uber Marketplace: upfront pricing](https://www.uber.com/us/en/marketplace/pricing/upfront-pricing/) — estimated trip inputs, marketplace factors and possible trip-change adjustments; US scope.
- [Uber Marketplace: surge pricing](https://www.uber.com/us/en/marketplace/pricing/surge-pricing/) — local demand and available supply.
- [Uber Marketplace: pricing](https://www.uber.com/us/en/marketplace/pricing/) — rider price and driver fare are different.
- [Uber India: understanding upfront fares](https://www.uber.com/in/en/blog/understanding-upfront-fares-2/) — January 17, 2018 explainer, not a current rate card or tax source.

Our implementation is **Uber-style upfront pricing with deterministic local surge**, version `upfront-demo-v2`. It is not Uber's private model or official city pricing. All coefficients below are project-owned demo assumptions:

1. Route distance = Haversine straight-line distance × 1.3, rounded to 0.01 km. Predicted minutes = ceiling(distance / 24 km/h × 60 × configured traffic factor), minimum three minutes. There is no live traffic feed or road-routing service.
2. Metered subtotal = INR 50 base + INR 12/km + INR 2/predicted minute.
3. Nearby demand = currently searching rides within 10 km plus this proposed request. Supply = eligible available drivers returned by Driver Service for that pickup and passenger count. The bounded local scans from Ride/Driver Service apply; these are simulator signals, not Uber marketplace data.
4. Demo multiplier: 1× when demand ≤ supply; 1.25× up to 2 requests/available driver; 1.5× up to 3; otherwise 2×. If supply is zero, keep 1× and expose no drivers rather than pretending a higher price creates availability. Thresholds and the 2× cap are our rules, not Uber's published surge formula. No personal characteristics influence pricing.
5. Add the rounded demand adjustment to the metered subtotal, then enforce the INR 80 minimum. Add INR 10 booking fee and any configured toll/surcharge amounts. Demo tax is computed on that sum using the configured basis-point rate. Tolls, surcharge and tax default to zero; no live toll/tax data or statutory rate is claimed.
6. Store the full breakdown, rates, demand/supply counts and pricing version in the five-minute quote. Booking requires accepting that quote. Completion and Payment Service use the stored amount even when supply, settings or pricing code later changes. Trip rerouting, extra stops, waiting penalties and post-trip repricing are outside the current ride feature.

All money is integer paise and fractional adjustments round to the nearest paise. Example with no surge: a one-kilometre modeled trip and three predicted minutes has INR 68 metered subtotal, INR 12 minimum adjustment and INR 10 booking fee, total INR 90. The `SIM_FARE_*` variables in `.env.example` configure the demo tariff on the server. They never come from browser request bodies. A traffic factor of 10000 basis points means 1×; tax of zero means no simulated tax. Older `sim-v1` fare snapshots continue to render and collect at their original price.

### Payment and fare checks

Run `npm run build`, then `npm run test:fare` and `npm run test:payment`. Payment tests create an isolated temporary PostgreSQL database and synthetic Auth accounts, exercise a real Ride HTTP billing server, and delete those fixtures afterwards. Coverage includes amount integrity, legacy snapshots, concurrent duplicate delivery, declines/retries, receipts, roles, stale versions, idempotency, service outages, HTTP delivery retry, malformed event quarantine and pagination. No SMTP messages or real payments are sent.

For the real Kafka consumer check, temporarily start only Kafka, set `$env:PAYMENT_TEST_KAFKA='true'` in the test terminal, run `npm run test:payment`, then remove that terminal variable and stop Kafka again. The check uses a unique disposable Kafka topic/group and the isolated test database, verifies consumer delivery and duplicate suppression, and removes its topic afterwards. Do not run multiple integration suites that mutate shared process configuration in one Node process.

### Realtime Service

The default local stack now includes Realtime Service on the internal port 3006.
Nginx upgrades `/ws`; the browser uses `wss://` automatically when hosted over HTTPS.
No credentials are sent in the URL or saved to browser storage.

The client sends one first-frame `{ "type": "authenticate", "token": "<in-memory access token>", "rideId": "<optional ride UUID>" }`.
Without a ride ID, the subscription follows the signed-in user's active ride.
The server verifies the current session and calls the authorized Ride Service API
for snapshots and (for drivers) current offers every 1.5 seconds. It only pushes
changed snapshots. Ride Service enforces participant ownership on every read,
including current driver location; Realtime has no cross-service database access.
This is snapshot-based server polling with WebSocket delivery, not Kafka event streaming.
It intentionally works without Kafka or a new database. Redis remains owned by
Driver Service for location/availability; no duplicate location store is introduced.

The frontend applies snapshots directly in the active-trip and driver-request screens.
Existing HTTP polling remains as recovery/reconciliation, and reconnect uses bounded
exponential backoff with jitter. Expired sessions refresh through the existing Auth flow.
Terminal or unauthorized subscriptions cannot expose other users' trips.
Origin checks, five-second authentication deadlines, 16 KiB frames, connection/message
limits, backpressure protection and ping/pong heartbeats bound each connection.
Use sticky-free independent snapshots when running multiple instances; upstream read
load scales with connections, so event-driven fanout is a future scaling improvement.

Run `npm run test:realtime` for isolated HTTP/WebSocket integration tests covering
ride changes, location updates, driver offers, ownership, session revocation,
backend failure/recovery, malformed messages, missing authentication and origin checks.
No real accounts or ride records are created by these tests.

## Notification Service

Both roles have a Notifications inbox: `/passenger/notifications` and
`/driver/notifications`. It includes unread counts in navigation, All/Unread filters,
20-item cursor pagination, individual read actions, mark-all-as-read and links to
owned trip/payment details. Lists refresh every 10 seconds while visible; the badge
refreshes every 15 seconds and immediately after read actions. These updates use HTTP
polling, while Realtime continues to handle active trip WebSockets independently.
The UI uses Lucide icons and the existing responsive black/white workspace design.

Notification data is stored in `uber_clone`, schema `notifications`: `messages`,
`preferences`, `email_jobs` and `rejected_events`. Ride lifecycle events and payment
attempts gain independent `notification_delivered_at` acknowledgements. Notification
Service pulls up to 50 pending records per source every three seconds over authenticated
internal HTTP, saves each event's recipient messages in a transaction, and acknowledges
only after persistence. A unique `(source,event_id,user_id)` key makes crash/replay
safe; a failed acknowledgement retries without creating another message or email job.
Source feeds read only their own service schemas. No business code joins service databases.
Unknown/malformed events are quarantined as a source ID and SHA256 hash, never raw payloads.
Existing ride/payment events are backfilled into the inbox once on first startup.
Driver payment messages explicitly describe passenger collections, not payouts.
This resource-conscious delivery path does not require Kafka or RabbitMQ.

Public API (bearer token, current-session/role ownership checks, no-store responses):
- `GET /api/notifications/?unread=true&cursor=<UUID>` — owned inbox and unread count.
- `POST /api/notifications/:id/read` — idempotent owned read acknowledgement.
- `POST /api/notifications/read-all` with `{ "before": "<ISO timestamp>" }` — reads only owned messages up to the supplied cutoff.
- `GET /api/notifications/preferences` and `PUT` with `{ "emailEnabled": true|false }`.
All writes require the existing `X-Requested-With: uber-clone` and allowed-origin checks.
Ride/Payment `/internal/notifications` feeds and `/internal/notifications/ack` require
`INTERNAL_SERVICE_TOKEN` and are blocked by Nginx. There is no public notification-creation endpoint.

### Optional email

In-app messages work with no email provider. `NOTIFICATION_EMAIL_ENABLED=false` is the
default; notification SMTP configuration is separate from Auth's Gmail settings and does
not inherit them. To test email safely with the existing local Mailpit service, set
`NOTIFICATION_EMAIL_ENABLED=true` in ignored `.env`, leave `NOTIFICATION_SMTP_HOST=mailpit`
and `NOTIFICATION_SMTP_PORT=1025`, then recreate Notification Service. A verified user
must also enable Email updates in their inbox. Only events occurring after that opt-in
create email jobs; historical inbox backfill does not send old emails. View local mail
at http://localhost:8025. No credentials are needed for Mailpit.

For an external provider, configure the separate `NOTIFICATION_SMTP_*` values locally;
use TLS port 465 with `NOTIFICATION_SMTP_SECURE=true` or STARTTLS port 587 with false.
Authenticated SMTP requires TLS. Never commit provider passwords. Delivery retries up
to five times with exponential backoff; failures do not block the in-app inbox. Opt-out
cancels pending jobs; a message already being sent may still arrive. SMTP is at-least-once:
a crash after server acceptance but before database commit can duplicate an email despite
a stable Message-ID. Terminal failures remain in `email_jobs` for inspection, with no
raw SMTP errors or recipient credentials logged. Email is transactional only; SMS,
mobile push and marketing broadcasts are outside this implementation.

`npm run test:notification` creates and drops an isolated local PostgreSQL database,
uses a mock Auth endpoint and loopback-only SMTP server, and covers ownership, revoked
sessions, validation/CSRF, read idempotence, pagination, source replay and acknowledgements,
poison-event quarantine, source outages, opt-in, SMTP failures/retries and opt-out.
No real user accounts or external email delivery are used by this test.
