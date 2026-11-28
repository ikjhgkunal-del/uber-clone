ALTER TABLE rides.events ADD COLUMN payment_delivered_at timestamptz;
CREATE INDEX pending_payment_events ON rides.events(created_at) WHERE type='ride.completed' AND payment_delivered_at IS NULL;
