CREATE TABLE rides.quotes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),customer_id uuid NOT NULL,pickup jsonb NOT NULL,destination jsonb NOT NULL,
 passengers integer NOT NULL CHECK(passengers BETWEEN 1 AND 4),fare jsonb NOT NULL,expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE rides.rides (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),quote_id uuid NOT NULL UNIQUE REFERENCES rides.quotes(id),customer_id uuid NOT NULL,driver_id uuid,
 passenger_name varchar(80) NOT NULL,preferences jsonb NOT NULL DEFAULT '{}',driver_snapshot jsonb,
 pickup jsonb NOT NULL,destination jsonb NOT NULL,passengers integer NOT NULL CHECK(passengers BETWEEN 1 AND 4),fare jsonb NOT NULL,
 status varchar(20) NOT NULL DEFAULT 'searching' CHECK(status IN ('searching','accepted','arrived','in_progress','completed','cancelled','no_driver')),
 version integer NOT NULL DEFAULT 1,idempotency_key uuid NOT NULL,search_expires_at timestamptz NOT NULL DEFAULT now()+interval '90 seconds',
 cancellation_reason varchar(200),cancelled_by varchar(10),release_pending boolean NOT NULL DEFAULT false,
 accepted_at timestamptz,arrived_at timestamptz,started_at timestamptz,completed_at timestamptz,cancelled_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(customer_id,idempotency_key)
);
CREATE UNIQUE INDEX one_active_customer_ride ON rides.rides(customer_id) WHERE status IN ('searching','accepted','arrived','in_progress');
CREATE UNIQUE INDEX one_active_driver_ride ON rides.rides(driver_id) WHERE driver_id IS NOT NULL AND status IN ('accepted','arrived','in_progress');
CREATE INDEX ride_customer_history ON rides.rides(customer_id,created_at DESC,id DESC);
CREATE INDEX ride_driver_history ON rides.rides(driver_id,created_at DESC,id DESC);
CREATE TABLE rides.offers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ride_id uuid NOT NULL REFERENCES rides.rides(id) ON DELETE CASCADE,driver_id uuid NOT NULL,
 status varchar(12) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','expired','withdrawn')),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '20 seconds',created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(ride_id,driver_id)
);
CREATE UNIQUE INDEX one_pending_offer_per_driver ON rides.offers(driver_id) WHERE status='pending';
CREATE UNIQUE INDEX one_pending_offer_per_ride ON rides.offers(ride_id) WHERE status='pending';
CREATE TABLE rides.events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ride_id uuid NOT NULL REFERENCES rides.rides(id) ON DELETE CASCADE,type varchar(60) NOT NULL,
 payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),published_at timestamptz
);
CREATE INDEX unpublished_ride_events ON rides.events(created_at) WHERE published_at IS NULL;
