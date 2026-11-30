CREATE TABLE notifications.kafka_rejections (
 topic text NOT NULL,partition_number integer NOT NULL,offset_value text NOT NULL,
 reason text NOT NULL,payload_hash text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(topic,partition_number,offset_value)
);
