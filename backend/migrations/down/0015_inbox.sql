BEGIN;
DROP TRIGGER diagnosis_notification ON diagnoses;
DROP TRIGGER comment_notification ON community_post_comments;
DROP TRIGGER welcome_notification ON accounts;
DROP FUNCTION notify_care_event();
DELETE FROM notifications WHERE category <> 'schedule';
ALTER TABLE notifications DROP COLUMN category, ALTER COLUMN cay_nguoi_dung_id SET NOT NULL,
 ALTER COLUMN lich_id SET NOT NULL, ALTER COLUMN hen_luc SET NOT NULL;
ALTER TABLE images ALTER COLUMN tai_khoan_id SET NOT NULL;
DELETE FROM schema_migrations WHERE name='0015_inbox.sql';
COMMIT;
