CREATE TABLE notifications.preferences (
 user_id uuid PRIMARY KEY,email_enabled boolean NOT NULL DEFAULT false,email varchar(254),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notifications.messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source varchar(12) NOT NULL CHECK(source IN ('rides','payments')),
 event_id uuid NOT NULL,user_id uuid NOT NULL,role varchar(12) NOT NULL CHECK(role IN ('customer','driver')),
 type varchar(50) NOT NULL,title varchar(100) NOT NULL,body varchar(500) NOT NULL,reference_id uuid NOT NULL,
 occurred_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),read_at timestamptz,
 UNIQUE(source,event_id,user_id)
);
CREATE INDEX notification_inbox ON notifications.messages(user_id,created_at DESC,id DESC);
CREATE INDEX notification_unread ON notifications.messages(user_id) WHERE read_at IS NULL;
CREATE TABLE notifications.email_jobs (
 notification_id uuid PRIMARY KEY REFERENCES notifications.messages(id) ON DELETE CASCADE,
 status varchar(12) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','cancelled','failed')),
 attempts integer NOT NULL DEFAULT 0,next_attempt_at timestamptz NOT NULL DEFAULT now(),sent_at timestamptz
);
CREATE TABLE notifications.rejected_events (
 source varchar(12) NOT NULL,event_id uuid NOT NULL,payload_hash char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(source,event_id)
);
