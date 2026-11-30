ALTER TABLE payments.attempts ADD COLUMN published_at timestamptz;
CREATE INDEX payment_kafka_outbox ON payments.attempts(created_at,id) WHERE published_at IS NULL;
