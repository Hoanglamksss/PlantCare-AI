CREATE TABLE reminder_preferences(user_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,email_enabled boolean NOT NULL DEFAULT false);
CREATE TABLE push_devices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,endpoint text NOT NULL UNIQUE);
CREATE TABLE reminder_deliveries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
 device_id uuid REFERENCES push_devices(id) ON DELETE CASCADE, attempts int NOT NULL DEFAULT 0,retry_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX reminder_due ON reminder_deliveries(retry_at);
CREATE FUNCTION enqueue_reminder() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.category='schedule' THEN
    INSERT INTO reminder_deliveries(notification_id) SELECT NEW.id FROM reminder_preferences WHERE user_id=NEW.tai_khoan_id AND email_enabled;
    INSERT INTO reminder_deliveries(notification_id,device_id) SELECT NEW.id,id FROM push_devices WHERE user_id=NEW.tai_khoan_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER care_delivery AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION enqueue_reminder();
