ALTER TABLE payments.attempts ADD COLUMN notification_delivered_at timestamptz;
CREATE INDEX payment_notification_pending ON payments.attempts(created_at,id) WHERE notification_delivered_at IS NULL;
