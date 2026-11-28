ALTER TABLE rides.events ADD COLUMN notification_delivered_at timestamptz;
CREATE INDEX ride_notification_pending ON rides.events(created_at,id) WHERE notification_delivered_at IS NULL;
