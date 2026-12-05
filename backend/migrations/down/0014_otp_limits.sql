BEGIN;
DELETE FROM account_email_challenges WHERE purpose='reset';
ALTER TABLE account_email_challenges DROP CONSTRAINT account_email_challenges_purpose_check;
ALTER TABLE account_email_challenges ADD CHECK (purpose IN ('register','change'));
DROP TABLE otp_send_history;
DELETE FROM schema_migrations WHERE name='0014_otp_limits.sql';
COMMIT;
