# Uber Clone

A ride-hailing simulator built with React, TypeScript and seven backend services.

This is my college project, with most of the focus on microservices, communication between services and deployment. I chose an Uber-style application because a single ride involves several connected flows: signing in, finding a driver, tracking the trip and collecting a payment. The project simulates those flows without requiring anyone to travel or make a real payment.

The frontend follows Uber's public web design, with separate passenger and driver workspaces. This is an independent student project and is not affiliated with Uber.

The deployed website is currently down because of AWS costing, but if you want you see how the UI looked without actually running it locally you can check out the [UI Screenshots](#ui-screenshots) folder.

## Contents

- [What works](#what-works)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Requirements](#requirements)
- [Local setup](#local-setup)
- [Running and stopping the project](#running-and-stopping-the-project)
- [Trying a complete ride](#trying-a-complete-ride)
- [Service details](#service-details)
- [API reference](#api-reference)
- [Optional integrations](#optional-integrations)
- [Monitoring](#monitoring)
- [Checks and tests](#checks-and-tests)
- [Current limitations](#current-limitations)

## What works

- Email/password authentication, Google sign-in, verification and password recovery.
- Role-based access for passengers and drivers, including ownership checks on protected data.
- Passenger profiles, saved places and ride preferences.
- Driver profiles, vehicle management, online availability and simulated locations.
- Fare estimates, driver matching, ride acceptance, cancellation and trip history.
- Live ride updates over WebSockets, with HTTP polling as a fallback.
- Simulated card/UPI payments, failed-payment retries and receipts.
- Notifications for ride and payment events, with unread counts and optional email delivery.
- Docker Compose, Nginx routing, database migrations and optional Prometheus/Grafana monitoring.

The website supports mobile, tablet and desktop layouts. Rider home opens directly into booking: a compact search panel, a map, and a ride-selection panel after searching. Activity, notifications and the account menu are in the top bar. Account settings have their own navigation for personal info, security and privacy. `customer` is the backend role name; the frontend calls the same role `passenger`.

## Tech stack

| Area | Tools |
| --- | --- |
| Frontend | React, Vite, React Router, Lucide React, Radix Dialog/Dropdown Menu, Howler |
| Maps | Google Maps JavaScript API, Places API (New), Geocoding API, official Google Maps loader |
| Backend | Node.js, TypeScript, Fastify |
| Database | PostgreSQL |
| Availability and location cache | Redis |
| Asynchronous event transport | Kafka |
| Local email testing | Mailpit |
| Infrastructure | Docker Compose, Nginx |
| Monitoring | Prometheus, Grafana, `@prometheus-io/client` |

## Architecture

| Service | Internal port | Responsibility | Data ownership |
| --- | --- | --- | --- |
| Authentication | 3001 | Accounts, roles, sessions and recovery | `auth` schema |
| User | 3002 | Passenger profiles, saved places and preferences | `users` schema |
| Driver | 3003 | Drivers, vehicles, availability and simulated movement | `drivers` schema and Redis |
| Ride | 3004 | Quotes, matching and the ride lifecycle | `rides` schema |
| Payment | 3005 | Simulated collections, retries and receipts | `payments` schema |
| Realtime | 3006 | Authorized WebSocket updates | No separate database |
| Notification | 3007 | Inbox, read state and email delivery jobs | `notifications` schema |

The local database is named `uber_clone`. Each database-owning service has its own schema. Business code uses authenticated HTTP contracts for immediate reads/actions and Kafka for asynchronous events, instead of reading other services’ tables directly. Foreign keys stay within a service's schema.

Nginx exposes the application at port 8080. It routes `/api/...` requests to the relevant backend and upgrades `/ws` connections. Backend ports stay inside the Docker network. PostgreSQL and Redis also have localhost-only ports for development tools and tests.

Ride events and payment attempts act as transactional outboxes. By default, Ride Service publishes to Kafka, Payment Service consumes completions and publishes payment results, and Notification Service consumes both streams. Consumers deduplicate event IDs through database constraints. `EVENT_TRANSPORT=http` is an explicit alternative transport; Kafka mode disables HTTP event delivery and notification-source polling.

```text
backend/
  auth-service/
  user-service/
  driver-service/
  ride-service/
  payment-service/
  realtime-service/
  notification-service/
  shared/
frontend/
database/migrations/
infrastructure/
  nginx/
  monitoring/
scripts/
tests/
docker-compose.yml
docker-compose.monitoring.yml
```

## Requirements

Install these before starting:

- Node.js 22 or newer, with npm.
- Git.
- Docker Desktop configured to run Linux containers.
- A browser and an internet connection for the first image download and build.

VS Code or another editor is useful for development. Postman and pgAdmin are optional; the application does not depend on them.

Docker Desktop must be running before you use the Docker commands below. Commands are shown for PowerShell on Windows. The repository can be placed anywhere; use your own checkout path.

## Local setup

### 1. Clone and install

```powershell
git clone https://github.com/ikjhgkunal-del/uber-clone.git
cd uber-clone
npm ci
npm --prefix frontend ci
```

The npm installs are needed for local builds, checks and frontend development. Docker also installs its dependencies inside the images.

### 2. Configure the environment

For a new checkout:

```powershell
Copy-Item .env.example .env
```

Keep an existing `.env`; do not overwrite working credentials when restarting the project.

Fill in these values:

| Variable | Required value |
| --- | --- |
| `POSTGRES_PASSWORD` | A unique local database password |
| `DATABASE_URL` | `postgres://uber:<URL-encoded-password>@postgres:5432/uber_clone` when using the default database user |
| `JWT_SECRET` | A random value of at least 32 characters |
| `INTERNAL_SERVICE_TOKEN` | A different random value of at least 32 characters |

`POSTGRES_USER` defaults to `uber`. Match the username/password in `DATABASE_URL` to the PostgreSQL settings. URL-encode special characters in the password when adding it to the connection URL.

You can generate a secret with this command. Run it separately for each secret and save the values only in `.env`:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

`.env` is ignored by Git. `.env.example` contains variable names and development defaults, with credential values left blank. Never put backend credentials in a `VITE_` variable, since those values can become part of the browser bundle.

### 3. Build and start

```powershell
docker compose up -d --build
```

The default stack includes all seven backend services, frontend, PostgreSQL, Redis, Nginx, Kafka and Mailpit (thirteen running containers). A short-lived Kafka volume initializer exits after preparing permissions. Kafka uses a persistent volume and a 128–256 MB JVM heap.

Open [http://localhost:8080](http://localhost:8080). There is no separate frontend/backend start command when using Docker. Database migrations run automatically at service startup.

| Local URL | Purpose |
| --- | --- |
| [localhost:8080](http://localhost:8080) | Application and API gateway |
| [localhost:8025](http://localhost:8025) | Mailpit inbox |
| [localhost:3008](http://localhost:3008) | Grafana, when monitoring is started |
| [localhost:9090](http://localhost:9090) | Prometheus, when monitoring is started |

## Running and stopping the project

After the first setup, open Docker Desktop, enter the repository directory and run:

```powershell
docker compose up -d
docker compose up -d --no-deps payment-service
```

If you removed the images or changed the code, add `--build` to rebuild the application. Docker downloads missing infrastructure images automatically. Removing images does not remove database data if the named volumes are preserved.

Useful commands:

```powershell
# Container status
docker compose ps

# Follow logs; Ctrl+C exits the log view without stopping the app
docker compose logs -f

# Logs for one service
docker compose logs -f ride-service

# Rebuild only a changed service
docker compose up -d --no-deps --build ride-service

# Stop application services; keep database volumes
docker compose stop
```

Monitoring is separate. If you started it, also run `npm run monitoring:stop`. Starting the default stack does not stop optional containers that were already running.

Mailpit is useful when testing email locally. With the default SMTP settings, verification and recovery messages appear in its inbox instead of going to real email addresses. If Auth is configured to use Gmail or another provider, its emails go through that provider. You can stop Mailpit with `docker compose stop mailpit` when neither Auth nor notifications needs it. The next normal Compose startup includes it again.

For frontend hot reload:

```powershell
npm --prefix frontend run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies `/api` and `/ws` to Nginx. OAuth and email links use port 8080 by default; keep `APP_URL` and `GOOGLE_REDIRECT_URI` consistent if changing the browser origin.

## Trying a complete ride

1. Start the default stack and Payment Service.
2. Register a driver and verify the email. Complete the driver details, add a vehicle and go online at a demo location.
3. In a separate browser profile, register and verify a passenger. Separate profiles avoid sharing the refresh cookie between accounts.
4. Request a ride with a pickup near the online driver. Search the pickup and destination and select a Google Places suggestion, or choose a map pin. Edited text clears the old coordinates until a result or pin is selected.
5. Accept the offer as the driver. Use **Move demo car**, then mark arrival, start the trip, move toward the destination and complete it.
6. Check ride history, the simulated payment, the passenger receipt and notifications in both accounts.

Selecting a declined payment outcome in Wallet & payments lets you test a failed collection. Change the outcome to success and retry the failed payment to complete that flow.

The gateway binds to localhost, so this setup is intended for browser profiles on the development computer. Testing from another physical device requires a separate network, origin and cookie configuration.

## Service details

### Authentication

Both roles use the same authentication system. Passwords are salted and hashed with scrypt. Access JWTs expire after fifteen minutes and stay in browser memory. Refresh tokens rotate, are stored as hashes in PostgreSQL, and use an HttpOnly, SameSite cookie.

Logout revokes the stored session. Other services verify sessions through Auth and reject revoked sessions on their next check. Password reset/change revokes the account's existing sessions. Verification and recovery links expire and can be used once.

Google sign-in uses the authorization code flow with PKCE, state/nonce checks and server-side identity verification. A password account is not silently linked to a Google account with the same email. Phone OTP, Apple sign-in and MFA are not implemented.

### Passenger and driver accounts

Passengers have a profile, up to twenty saved places, and preferences shown to the assigned driver. Only one Home and one Work location can be saved. Profile/preference versions reject stale updates.

Drivers can manage up to three vehicles and select one active vehicle. Each vehicle has a ride category: car, sedan, XL, auto or bike. Matching, the offer feed and acceptance all enforce that category and passenger capacity. A category change after dispatch cannot be accepted using the old offer. Existing vehicles default to car; existing vehicles with at least six passenger seats migrate to XL. Going online requires verified email, an international-format phone number, a simulated license with a valid expiry date and an active vehicle. These are simulator checks, not document or identity verification. Phone numbers are unverified.

Redis holds short-lived availability and simulated location records. The online lease lasts ninety seconds and the driver workspace renews it every twenty seconds. An expired lease requires going online again. Closing a tab may leave the last record until expiry; another open tab can continue heartbeats. Assigned drivers cannot edit vehicles or go offline until their trip is released.

Driver home uses a map with an online/offline control and a demo-location picker. While online and available, one shared request feed listens across the driver workspace, including account and vehicle pages. A nearby offer opens a timed card with pickup, destination, passenger count, estimated trip details and the simulated passenger fare. Accept opens the trip; the close button ignores the offer through the existing decline API. Expired offers disappear and cannot be accepted from the card. This follows the [driver request flow](https://www.uber.com/us/en/drive/driver-app/) described by Uber, while keeping this project's twenty-second offer deadline and simulator limits.

The speaker button enables a short original request cue through Howler. Sound starts off, requires a user gesture, and remains enabled while navigating within the current driver workspace. Each offer plays once, rather than on every live update. Muting, ignoring, accepting, expiry or leaving the workspace stops the cue. Reloading resets the sound setting. A browser tab must remain open; this is not an operating-system push notification or an alert when the browser is closed. The audio library loads separately, and no real passenger data or earnings are fabricated for the request card.

### Rides and matching

Quotes support one to four passengers and points 0.2-100 km apart by straight-line distance. Quotes expire after five minutes. Booking uses a UUID `Idempotency-Key`; retrying the same request returns the same ride, while reusing the key for a different quote is rejected. Database constraints allow only one active ride per passenger and driver.

Matching looks for eligible online drivers within 10 km. Offers last twenty seconds and the search lasts up to ninety seconds. Declined/expired candidates are not offered the same ride again. The current implementation scans at most 1,000 Redis availability keys and returns up to twenty candidates.

The normal lifecycle is:

```text
searching -> accepted -> arrived -> in_progress -> completed
```

Either participant can cancel an active ride. Only the assigned, verified driver can advance it. Arrival and completion require the simulated car to be within 300 m of the relevant stop. Moving the car does not automatically advance trip status. Reloading resumes an existing trip.

Driver reservations happen through Driver Service. Failed acceptance is compensated when possible; completion/cancellation records a pending release for retry. Reconciliation releases orphaned reservations older than sixty seconds while preserving active trips. Lifecycle changes and their events are written in the same database transaction.

### Fare estimates

The rider compares Uber Go, Auto, Bike, Go Sedan and UberXL before requesting. Each option has its own stored quote, fare breakdown and expiry. The server calculates all options from one route lookup; the browser sends only the selected quote ID when booking. Capacity filters remove options that cannot carry the requested party (up to six).

| Category | Passenger limit | Base, distance, time and minimum rate factor |
| --- | --- | --- |
| Uber Go | 4 | 1.00× |
| Auto | 3 | 0.70× |
| Bike | 1 | 0.42× |
| Go Sedan | 4 | 1.15× |
| UberXL | 6 | 1.65× |

These are simulator coefficients in `backend/shared/src/ride-products.ts`. Fixed booking fees and configured extras are added separately. Supply and demand are counted per category. All categories currently share the same driving-distance/time estimate; dedicated bike/auto routing and real city tariffs are outside this simulation.

The model is `upfront-demo-v3`: Uber-style upfront pricing with deterministic local surge. Uber's public descriptions informed the approach; the coefficients are project assumptions, not official Uber rates or its private algorithm.

| Component | Demo value |
| --- | --- |
| Base fare | INR 50 |
| Distance | INR 12/km |
| Time | INR 2/minute |
| Minimum fare before fees | INR 80 |
| Booking fee | INR 10 |
| Tolls, surcharge and tax | Zero by default |

With a configured server Routes key, Ride Service requests Google driving distance and duration before calculating the quote. It uses `TRAFFIC_UNAWARE` routing, so this is a road-based estimate without live traffic. The browser cannot submit a distance, duration or fare. If server routing is not configured, the explicitly labeled demo estimate uses Haversine distance multiplied by 1.3, an assumed 24 km/h and the configured traffic factor. A configured Google provider failure returns an error instead of silently changing the pricing model.

Demand counts searching rides within 10 km plus the proposed request. Supply counts eligible nearby candidates. Demand at or below supply uses 1x; up to twice supply uses 1.25x; up to three times supply uses 1.5x; higher demand uses 2x. With no available drivers, the estimate stays at 1x and reports no availability.

Amounts use integer paise. The multiplier applies to base, distance and time, followed by the minimum fare, fees/extras and any configured demo tax. Rates are configurable through `SIM_FARE_*`. The quote stores the breakdown and pricing version; booking and payment use that saved amount even if conditions later change. Waiting charges, extra stops and post-trip repricing are not implemented.

References: [upfront pricing](https://www.uber.com/us/en/marketplace/pricing/upfront-pricing/), [surge pricing](https://www.uber.com/us/en/marketplace/pricing/surge-pricing/), [rider pricing and driver earnings](https://www.uber.com/us/en/marketplace/pricing/), and the [2018 India upfront-fare explainer](https://www.uber.com/in/en/blog/understanding-upfront-fares-2/). These were reviewed on November 28, 2026; the older India article is not a current rate card.

### Payments

Completed rides produce one simulated collection. Cancelled and unmatched rides do not. Ride Service publishes pending outbox events approximately every two seconds. Payment Service consumes `ride.completed` from Kafka and fetches the canonical ride amount through an internal API instead of trusting a browser or event-supplied price. Payment attempts form a second outbox, published to `payment-events`. In explicit HTTP mode, the original five-second completion delivery worker is used instead.

Passengers choose Demo card ending 4242 or Demo UPI. Successful payments have printable/downloadable receipts. Failed payments require an explicit retry with the current version and an idempotency key; replaying a completion event does not retry a decline. Transactions, unique constraints and an inbox prevent duplicate attempts across delivery, replay and concurrent requests.

Driver payment history shows passenger collections, not driver earnings. No real card numbers, CVVs, UPI IDs, bank details or payment-provider credentials are collected. Refunds, commissions and payouts are not implemented. Receipts are simulation records, not tax invoices.

### Realtime updates

Realtime authenticates the first WebSocket frame and reads the authorized Ride API every 1.5 seconds. It pushes changed ride/location snapshots and driver offers. It has no separate location database and does not accept client location writes; Driver Service owns those changes.

Tokens are sent in the first frame, not in URLs or browser storage. The service checks origins, revalidates sessions and ownership, limits frames/messages/connections, applies backpressure protection and uses ping/pong heartbeats. Reconnect uses exponential backoff with jitter. HTTP polling remains as recovery. This is snapshot polling with WebSocket delivery, rather than Kafka-based push.

### Notifications

Both accounts have a persistent inbox with read/unread state, filters, pagination and links to owned trips/payments. The inbox refreshes every ten seconds while visible; navigation counts refresh every fifteen seconds and after read actions.

Notification Service consumes `ride-events` and `payment-events` in its own consumer group. It commits Kafka offsets after storing messages. `(source, event_id, user_id)` is unique, so replay does not create another message or email job. Malformed/unsupported messages are recorded in `notifications.kafka_rejections` using topic, partition, offset, reason and payload hash; database/network failures retry without intentionally advancing the failed offset. In HTTP mode, pending records are polled and acknowledged every three seconds instead. The email worker runs independently of either transport.

Email is off by default and has separate SMTP settings from Auth. Enabling it also requires a verified user's opt-in. Old events do not produce backfill emails. Failed sends retry up to five times with exponential backoff; opting out cancels pending jobs. An in-flight email may still arrive, and a crash after SMTP acceptance can cause a duplicate despite a stable Message-ID. In-app delivery is independent of email delivery.

The booking screen starts with empty pickup and dropoff placeholders. On desktop (1000px and wider), the search panel, map and request bar stay in place while the ride list scrolls independently. Mobile uses a stacked map and booking flow with a fixed request bar. Requested and ended rides use a compact status panel beside the map on desktop, with expandable fare/reference details and panel-only scrolling when necessary. The top navigation stays visible on scrolling pages, including mobile. Interface text uses Uber Move Text and headings use Uber Move, loaded from Uber’s public font endpoint with a system fallback. See the [Uber typography guidance](https://base.uber.com/6d2425e9f/v/56139/p/976582-typography/b/98142c) and [ride options](https://www.uber.com/in/en/ride/ride-options/). Vehicle illustrations are local SVGs; interface icons use Lucide React.

The notification bell opens a responsive Radix popover with the five latest updates, read controls and a link to the full notification centre. The full inbox keeps all/unread filtering, pagination and email preferences in a compact layout. Account details and security are grouped under Manage account; the account home provides shortcuts and verification status. Routine screens use ride/location wording; simulation disclosures remain on the legal pages and payment screens use “This is a simulated payment.”

## API reference

The paths below include the Nginx prefix. Protected routes use a Bearer access token. All writes require `X-Requested-With: uber-clone`; supplied origins must match `CORS_ORIGIN`. Services validate role and ownership themselves. Pagination uses cursors and returns twenty records per page where supported.

| Service | Prefix | Routes |
| --- | --- | --- |
| Auth | `/api/auth` | `POST /register`, `/login`, `/refresh`, `/logout`, `/forgot-password`, `/reset-password`, `/verify-email`, `/resend-verification`, `/change-password`; `GET /me`, `/config`, `/access/customer`, `/access/driver`, `/google/start`, `/google/callback` |
| User | `/api/users` | `GET/PUT /me`; `GET/POST /me/places`; `PUT/DELETE /me/places/:id`; `GET/PUT /me/preferences` |
| Driver | `/api/drivers` | `GET /vehicle-types`; `GET/PUT /me`; `GET/POST /me/vehicles`; `PUT/DELETE /me/vehicles/:id`; `POST /me/vehicles/:id/activate`; `GET/PUT /me/availability`; `POST /me/heartbeat`; `PUT /me/location` |
| Ride | `/api/rides` | `POST /quotes`, `/quote-options`, `/`; `GET /maps/config`, `/active`, `/history`, `/offers`, `/:id`, `/:id/route`; `POST /offers/:id/decline`, `/:id/accept`, `/:id/arrive`, `/:id/start`, `/:id/complete`, `/:id/simulate`, `/:id/cancel` |
| Payment | `/api/payments` | `GET/PUT /preferences`; `GET /history`, `/rides/:rideId`, `/:id`, `/:id/receipt`; `POST /:id/retry` |
| Notification | `/api/notifications` | `GET /`, `/preferences`; `PUT /preferences`; `POST /:id/read`, `/read-all` |
| Realtime | `/ws` | WebSocket connection with first-frame authentication |

Common request bodies:

| Operation | Body / extra header |
| --- | --- |
| Create quote | `{pickup: {label, latitude, longitude}, destination: {label, latitude, longitude}, passengers}` |
| Book ride | `{quoteId}` and UUID `Idempotency-Key` |
| Advance/simulate ride | `{version}` |
| Compare ride options | `POST /api/rides/quote-options` with `{pickup, destination, passengers}` |
| Driver vehicle categories | `GET /api/drivers/vehicle-types` |
| Save a vehicle | Include `vehicleType`: `car`, `sedan`, `xl`, `auto` or `bike` with the vehicle details |
| Cancel ride | `{version, reason}` |
| Set availability | `{online: true, latitude, longitude}` or `{online: false}` |
| Update driver location | `{latitude, longitude}` |
| Retry payment | `{version}` and UUID `Idempotency-Key` |
| Mark notifications read | `POST /:id/read`, or `/read-all` with `{before: "<ISO timestamp>"}` |
| Notification email preference | `{emailEnabled: true}` or `{emailEnabled: false}` |
| WebSocket first frame | `{type: "authenticate", token: "<access token>", rideId: "<optional UUID>"}` |

Internal APIs use a separate `INTERNAL_SERVICE_TOKEN` in `X-Service-Token`. Nginx blocks internal driver, ride, payment and notification paths. Public clients must never receive that token. Metrics use a different credential and are also blocked at the public gateway.

## Optional integrations

### Google Maps and address search

Enable Maps JavaScript API, Places API (New) and Geocoding API in a Google Cloud project with active billing. Create a separate browser key restricted to those APIs and to `http://localhost:8080/*` and `http://localhost:5173/*`. Save it as `GOOGLE_MAPS_BROWSER_KEY` in the ignored root `.env`, then run `docker compose up -d --no-deps --build ride-service frontend`. Set `GOOGLE_MAPS_MAP_ID` to your own JavaScript map ID before deployment; development defaults to `DEMO_MAP_ID`.

The key is browser-visible by design. Ride Service returns only the browser key and map ID through authenticated `/api/rides/maps/config`; never use an unrestricted or server-secret key here. Frontend pages send only the origin as the cross-origin referrer so Google can validate website restrictions.

Booking uses debounced Google Places suggestions, separate autocomplete session tokens, and minimal selected-place fields (address and location). Selecting a result sets its coordinates; typing a different address invalidates the old selection. Pin clicks can resolve an address through Geocoding. Manual coordinates remain available in the location dialog. Map instances stay mounted across quote countdowns, and resizing does not repeatedly reset the camera.

For a road preview, also enable **Routes API** and add it to the browser key's API restrictions. The map requests a driving route after both stops are selected. It draws the road polyline and shows route distance/time; moving the demo driver does not request another route or reset the camera. With only a browser key, this is a preview and the fare remains explicitly labeled as a demo estimate.

For **road-based fares**, create a separate server key restricted to Routes API and the server's public egress IP. Save it as `GOOGLE_ROUTES_API_KEY` in `.env`, then recreate Ride Service. Website restrictions apply to the browser key; do not remove them or reuse that key as an unrestricted server credential. `ROUTING_PROVIDER=auto` uses Google when the server key exists and demo calculations otherwise. `google` requires the server key at startup; `demo` disables server Routes calls. Neither the server key nor the provider's raw errors are returned to the browser.

Routes requests have a six-second timeout, minimal response fields and bounded distance/duration. Single-quote requests are limited to thirty per minute per IP, and `/api/rides/quote-options` to fifteen; authorized trip-route refreshes to twenty. Route geometry is not stored in PostgreSQL or browser storage. A quote returns its geometry once; viewing a saved trip fetches a fresh authorized route. The saved fare retains its pricing breakdown and source, and is not recalculated when a trip is reloaded. The simulated car still moves between coordinates; the map is not turn-by-turn navigation. Public `/privacy` and `/terms` pages describe the simulator and Google integrations.

`npm run test:routing` checks the server adapter, safe provider failures and route-based fare inputs without Google credentials. For an explicit live browser-provider check, set `LIVE_MAPS_TEST=true` and run `node --env-file=.env scripts/check-maps.mjs`. This consumes provider allowance, creates a disposable local account, checks desktop/mobile route display and saves screenshots under ignored `.local/verification/`. It never books a ride. See Google's [Routes API reference](https://developers.google.com/maps/documentation/routes/reference/rest/v2/TopLevel/computeRoutes), [Routes library](https://developers.google.com/maps/documentation/javascript/routes/get-a-route) and [API security guidance](https://developers.google.com/maps/api-security-best-practices).

Free allowances vary by billing eligibility and API SKU; usage beyond them can be billed. Configure quotas and budget alerts in Google Cloud. Budget alerts alone do not stop charges. `BillingNotEnabledMapError` means billing is not active for the key’s project, even when the key is saved correctly. Maps/Places require a live provider check after billing activation; a successful application build does not verify provider authorization.

### Google sign-in

1. Create/select a project in [Google Cloud Console](https://console.cloud.google.com/) and configure the OAuth consent screen for this project.
2. Add test accounts while the app is in testing mode.
3. Create a Web application OAuth client. Use `http://localhost:8080` as the authorized origin.
4. Add `http://localhost:8080/api/auth/google/callback` as the exact redirect URI.
5. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` in the ignored `.env`.
6. Run `docker compose up -d --force-recreate auth-service` and reload the login page.

New Google accounts use the role selected during registration. Returning accounts keep their existing role. See Google's [web-server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) for provider configuration.

### Email

Auth uses `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM` and optional `SMTP_USER`/`SMTP_PASSWORD`. Mailpit is the default. Configure an external provider in `.env` if you want real delivery.

For notification email, set `NOTIFICATION_EMAIL_ENABLED=true` and configure `NOTIFICATION_SMTP_*` separately. The default notification host/port is Mailpit at `mailpit:1025`, with no credentials. Recreate Notification Service, then enable Email updates in the verified user's inbox. Auth's Gmail credentials are not inherited.

Authenticated notification SMTP requires TLS. Use the provider's TLS settings and keep passwords out of Git. Local Mailpit messages are available at [localhost:8025](http://localhost:8025).

### Kafka

Kafka is enabled by default with `EVENT_TRANSPORT=kafka`. Start/rebuild with `docker compose up -d --build`; recreate Ride, Payment and Notification Services after changing transport configuration.

```text
Ride state + event in PostgreSQL
  -> Ride outbox publisher -> ride-events
       -> Payment consumer -> trusted fare lookup -> simulated payment + attempt
            -> Payment outbox publisher -> payment-events
       -> Notification consumer <- payment-events
            -> Inbox + optional email jobs
```

| Setting | Default |
| --- | --- |
| Ride topic | `ride-events` |
| Payment topic | `payment-events` |
| Payment consumer group | `uber-clone-payments-v1` |
| Notification consumer group | `uber-clone-notifications-v1` |

Messages have a schema version, event ID, type, reference IDs, recipient IDs and occurrence time. Keys use the ride UUID to keep each ride's events in the same partition within a topic. Events exclude addresses, email addresses, passwords and credentials. There is no ordering guarantee across the two topics.

Publishers mark database rows only after Kafka acknowledges them. A failure between publication and marking can produce a duplicate; payment inboxes and notification uniqueness constraints make processing idempotent. Consumer offsets advance after successful handling or durable rejection. Transient failures reconnect and retry. This is at-least-once delivery, not distributed exactly-once processing. Payment consumers still validate the saved amount through Ride Service.

The local broker uses three partitions for newly auto-created topics, one replica, seven-day retention and a 100 MB retention limit per partition. Existing topic settings are preserved. One broker provides a useful development demo, not replicated production availability. Stopping Kafka leaves outbox records pending; it does not undo completed rides. A restarted consumer resumes from its group offsets; a new group reads retained history.

To demonstrate catch-up, stop Notification Service, complete a ride, then start Notification Service again. Its inbox catches up from Kafka. `npm run test:kafka` automates this and also checks payment downtime, duplicate/invalid events and broker restart recovery. It briefly stops/restarts local services, restores them in cleanup and deletes only its own account fixtures. Run it without concurrent browser/service tests.

For the explicit HTTP alternative, set `EVENT_TRANSPORT=http` in `.env`, then run:

```powershell
docker compose up -d --no-deps ride-service payment-service notification-service
docker compose stop kafka
```

This switches all three services together. It is a manual mode change, not an automatic failover during broker outages. The default full-stack startup includes Kafka again. Old HTTP delivery markers are separate from Kafka publication markers; switching modes may replay records safely through the same deduplication rules.

References: [KafkaJS consumers](https://kafka.js.org/docs/consuming) and [KafkaJS producers](https://kafka.js.org/docs/producing).

## Monitoring

Monitoring is optional and does not start with the normal application command.

```powershell
npm run monitoring:up
npm run monitoring:check
npm run monitoring:test-rules
npm run monitoring:status
npm run monitoring:stop
```

`monitoring:up` generates credentials if needed, builds the services and starts Prometheus/Grafana through `docker-compose.monitoring.yml`. It uses the configured event transport and includes the default Kafka broker. `monitoring:setup` only prepares the credentials. Allow two fifteen-second scrape intervals after a fresh startup before checking results.

Grafana is at [localhost:3008](http://localhost:3008), with username `admin`. Read its password locally from `.local/monitoring/grafana-admin-password`. The scrape token is in `.local/monitoring/metrics-token`. Both files are ignored by Git and excluded from Docker build contexts. Setup preserves existing credentials. On Linux, the generated mode-0600 files must be readable by the corresponding container users.

Keep the password file with the Grafana volume: its first startup initializes the admin password, and replacing the file alone does not reset an existing account.

The provisioned **Service Operations** dashboard covers seven services in fifteen panels: availability, dependency checks, request rate, 5xx errors, p95 latency, Node memory, database pool pressure, delivery backlogs, email failures and WebSocket connections. Seven alert rules cover outages, dependency failures, sustained errors/latency, old deliveries, exhausted email retries and failed queue-metric collection. Alerts are visible in the dashboards; Alertmanager and external alert delivery are not configured.

Metrics labels contain fixed service names, route templates, methods, status codes and queue/pool names. They exclude headers, bodies, query strings, account details, tokens and record IDs. Unknown URLs share an `unmatched` label. Health checks and scrapes do not count as application traffic. Queue queries read only the owning service's schema and have a 1.5-second statement timeout. Collection failure removes stale values instead of reporting an empty queue.

Both monitoring UIs bind to localhost. Grafana disables anonymous access and sign-up. Metrics require their separate bearer token; without monitoring configuration, `/metrics` returns 404. Node RSS is not total Docker/WSL RAM. Pool `total` includes `idle`, and `waiting` counts requests waiting for a connection; those series should not be added together. Latency/rate panels need traffic and multiple samples.

Each monitoring container has a 256 MB memory cap and 0.5 CPU limit. Prometheus retains two days or approximately 256 MB of time-series blocks; head/WAL data can use additional disk. Stopping monitoring keeps the data volumes. Base Compose commands may recreate backends without token mounts; use `monitoring:up` to restore the overlay when needed.

Configuration references: [Prometheus client](https://github.com/prometheus/client_js), [Prometheus configuration](https://prometheus.io/docs/prometheus/latest/configuration/configuration/), [Grafana provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/) and [Grafana Docker configuration](https://grafana.com/docs/grafana/latest/setup-grafana/configure-docker/).

## Checks and tests

### GitHub Actions

The `Project checks` workflow runs on pushes, pull requests and manual dispatch. One job installs the lockfile dependencies, checks tracked files for known credential patterns, validates the CI setup helper, builds all backend/frontend packages, checks TypeScript and frontend lint, and runs provider-independent pricing, routing, realtime and metrics tests.

The second job builds the Docker images and starts a disposable application stack. It runs the service and gateway suites, desktop/mobile browser journeys, real Kafka delivery/failure tests and monitoring rule validation. It removes its containers and volumes at the end, including on failure. That cleanup applies only to the disposable GitHub runner, not your development computer.

CI generates fresh test database/session credentials and uses Mailpit. It has no Google or Gmail credentials and does not make live Google calls, deploy the project or publish images. The workflow token has read-only repository access, action versions are pinned to commit SHAs and superseded runs on the same branch are cancelled. No traces, screenshots, database contents or `.env` files are uploaded as artifacts. The credential check catches selected common patterns; it does not replace provider key restrictions or a review before pushing.

Results appear in the repository's **Actions** tab and on commits/pull requests. A failed check does not undo a direct push to `main`. If pull requests are used later, repository rules can require `Builds, types and lint` and `Services, Docker and browser journeys` before merging. CI is verification only; cloud deployment remains separate work.

### Local checks

Build the backend packages before running integration suites. Local PostgreSQL, Redis, Auth and Nginx must be running for the suites that use them. Start Payment Service before its gateway-dependent checks.

```powershell
npm run build
npm run typecheck
npm --prefix frontend run build
npm --prefix frontend run lint
```

After building the backend, `npm run test:services` runs the service suites in separate processes and checks a complete trip through the running gateway. This includes matching, WebSocket reconnects, a declined payment and retry, receipts, notifications, ownership and cancellation without a charge. Start Mailpit for these checks even if your normal Auth configuration uses Gmail.

For desktop and mobile browser checks:

```powershell
npx playwright install chromium
npm run test:browser
```

Playwright uses isolated passenger/driver browser contexts at 1440px and 390px, temporary verified accounts and manual coordinates. Google calls are disabled in these automated browser tests; live Google provider authorization is checked separately. Tests cover booking, editing an address, role redirects, accepting/completing a trip, page reload recovery, receipts, notifications, history and account edits. Request-card checks exercise offers on another driver page, one audible cue per offer, muting, ignoring, expiry without acceptance and a narrow 320px layout. Browser contexts close and fixture data is removed after each run. Run these suites sequentially against the local simulator; repeated runs can hit its normal login rate limit. Test output and browser reports are ignored by Git, and traces/videos are disabled so session credentials are not captured in artifacts.

| Command | Covers |
| --- | --- |
| `npm run test:auth` | Registration, verification/recovery, sessions, password changes, roles and request validation |
| `npm run test:auth:gateway` | Login, refresh, account lookup, logout and frontend routes through Nginx |
| `npm run test:user` | Passenger persistence, saved-place limits, preferences, ownership and stale updates |
| `npm run test:driver` | Driver/vehicle ownership, online leases, Redis recovery and simulated movement |
| `npm run test:ride` | Quotes, matching, reservations, lifecycle, idempotency, ownership and failure recovery |
| `npm run test:fare` | Fare totals, minimums, surge, configurable rates and invalid inputs |
| `npm run test:routing` | Google road distance/time, minimal field masks, safe failures and server fare inputs |
| `npm run test:payment` | Canonical amounts, duplicate delivery, declines/retries, receipts and ownership |
| `npm run test:realtime` | WebSocket authentication, ownership, revocation, snapshots and recovery |
| `npm run test:notification` | Inbox/read state, pagination, source replay, SMTP retries and opt-out |
| `npm run test:metrics` | Private endpoints, bounded labels, registry isolation and failed probe recovery |
| `npm run monitoring:test-rules` | Prometheus configuration and synthetic alert scenarios |
| `npm run monitoring:check` | Seven live scrapes, dependency/queue checks, dashboard queries and access restrictions |

Tests use disposable local fixtures and clean them up. Auth tests send only to local Mailpit; notification email tests use a loopback test SMTP server. Live Google sign-in requires credentials and manual interaction. Do not combine integration suites that change process configuration into one Node process.

The service suite also interrupts only its own idle PostgreSQL connection and verifies that the next query reconnects. Service pools handle idle disconnect events without logging connection strings. Temporary database cleanup waits for connections to close instead of forcefully terminating them.

For the optional real-broker checks, start Kafka and wait for it to become healthy:

```powershell
docker compose up -d --wait kafka
npm run test:ride:events
$env:PAYMENT_TEST_KAFKA = 'true'
npm run test:payment
Remove-Item Env:PAYMENT_TEST_KAFKA
docker compose stop kafka
```

The isolated broker checks use temporary topics/groups and databases. Keep Kafka running for the default application mode. `npm run test:kafka` additionally verifies the deployed services and intentionally interrupts them during the test.

`npm run test:kafka` should be run separately from the other suites because it intentionally interrupts the broker and consumers. It leaves the Kafka-backed application running when it finishes.

## Current limitations

Trips, driver movement and payments are simulated. Google road previews work with the browser key when Routes API is enabled. Road-based fares additionally require the separate server Routes key; otherwise fares use labeled demo distance/time estimates. Routing does not use live traffic. Google Maps features require the configured APIs, key restrictions and active billing. Leaflet and the previous tile URL setting are no longer used.

Matching uses a bounded Redis scan, and Realtime reads authorized snapshots per connection. Those choices suit this project; a larger deployment would need indexed geospatial matching and event-driven fan-out. Redis lease expiry can leave a driver visible briefly after a tab closes or a session is revoked.

The local services share one PostgreSQL instance/user, although schema ownership is separated in code. Cloud deployment, HTTPS certificates, separate production database roles, CI/CD, backups/restore checks and deployment-scale load testing remain to be done. A public deployment also needs `COOKIE_SECURE=true`, matching origin/OAuth URLs, service identity/TLS and a configured mail provider.

The frontend uses Lucide for UI icons, Radix for dialogs and the official Google Maps loader for maps. The Uber wordmark asset comes from Simple Icons; brand marks are kept separate from interface icons. The project follows the public Uber layout while keeping its student-simulator identity visible.

## Development workflow

Changes are made in small increments. Review and run the relevant checks before committing. The project owner handles commits and pushes. Keep credentials, `.env`, `.local/`, private keys, dependencies and build output out of Git.
