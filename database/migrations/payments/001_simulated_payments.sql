CREATE TABLE payments.preferences (
 user_id uuid PRIMARY KEY, method varchar(16) NOT NULL DEFAULT 'demo_card' CHECK(method IN ('demo_card','demo_upi')),
 scenario varchar(12) NOT NULL DEFAULT 'success' CHECK(scenario IN ('success','decline')),version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE payments.payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ride_id uuid NOT NULL UNIQUE,customer_id uuid NOT NULL,driver_id uuid NOT NULL,
 amount integer NOT NULL CHECK(amount>0),currency char(3) NOT NULL CHECK(currency='INR'),fare jsonb NOT NULL,
 pickup_label varchar(300) NOT NULL,destination_label varchar(300) NOT NULL,completed_at timestamptz NOT NULL,
 status varchar(12) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','succeeded','failed')),method varchar(16) NOT NULL DEFAULT 'demo_card' CHECK(method IN ('demo_card','demo_upi')),
 failure_code varchar(30),version integer NOT NULL DEFAULT 1,receipt_number varchar(48) NOT NULL UNIQUE,paid_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_customer_history ON payments.payments(customer_id,created_at DESC,id DESC);
CREATE INDEX payment_driver_history ON payments.payments(driver_id,created_at DESC,id DESC);
CREATE TABLE payments.attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),payment_id uuid NOT NULL REFERENCES payments.payments(id) ON DELETE CASCADE,
 idempotency_key uuid NOT NULL,attempt_number integer NOT NULL,method varchar(16) NOT NULL,scenario varchar(12) NOT NULL,
 outcome varchar(12) NOT NULL CHECK(outcome IN ('succeeded','failed')),failure_code varchar(30),created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(payment_id,idempotency_key),UNIQUE(payment_id,attempt_number)
);
CREATE TABLE payments.inbox (
 event_id uuid PRIMARY KEY,ride_id uuid NOT NULL,payment_id uuid NOT NULL REFERENCES payments.payments(id) ON DELETE CASCADE,processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE payments.rejected_events (
 topic varchar(200) NOT NULL,partition_number integer NOT NULL,offset_value varchar(32) NOT NULL,
 reason varchar(80) NOT NULL,payload_hash varchar(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(topic,partition_number,offset_value)
);
