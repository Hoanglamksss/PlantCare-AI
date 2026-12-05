BEGIN;
DROP TRIGGER care_delivery ON notifications;
DROP FUNCTION enqueue_reminder();
DROP TABLE reminder_deliveries,push_devices,reminder_preferences;
DELETE FROM schema_migrations WHERE name='0017_delivery.sql';
COMMIT;
