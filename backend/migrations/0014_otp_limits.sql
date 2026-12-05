ALTER TABLE account_email_challenges DROP CONSTRAINT account_email_challenges_purpose_check;
ALTER TABLE account_email_challenges ADD CHECK (purpose IN ('register','change','reset'));
CREATE TABLE otp_send_history (recipient_hash text NOT NULL, sent_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX otp_send_recipient_time ON otp_send_history(recipient_hash, sent_at DESC);
CREATE INDEX otp_send_expiry ON otp_send_history(sent_at);
