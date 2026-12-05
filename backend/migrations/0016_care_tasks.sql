ALTER TABLE care_schedules RENAME TO care_tasks;
ALTER TABLE care_tasks RENAME COLUMN tai_khoan_id TO user_id;
ALTER TABLE care_tasks RENAME COLUMN cay_nguoi_dung_id TO plant_id;
ALTER TABLE care_tasks RENAME COLUMN tieu_de TO title;
ALTER TABLE care_tasks RENAME COLUMN hoat_dong TO type;
ALTER TABLE care_tasks RENAME COLUMN dang_bat TO is_active;
ALTER TABLE care_tasks DROP CONSTRAINT care_schedules_hoat_dong_check;
ALTER TABLE care_tasks ADD CHECK (type IN ('watering','fertilizing','observation','pruning','repotting','custom','rotation','misting'));
ALTER TABLE care_tasks ADD COLUMN remind_before integer NOT NULL DEFAULT 0 CHECK(remind_before IN (0,5,30,60,1440)),
 ADD COLUMN note text NOT NULL DEFAULT '' CHECK(length(note)<=1000),
 ADD COLUMN fired boolean NOT NULL DEFAULT false,
 ADD COLUMN start_at timestamptz GENERATED ALWAYS AS ((ngay_bat_dau+gio_hen) AT TIME ZONE 'Asia/Ho_Chi_Minh') STORED,
 ADD COLUMN recurrence_rule text GENERATED ALWAYS AS (loai_lap || '/' || khoang_lap::text) STORED;
UPDATE care_tasks t SET fired=true WHERE loai_lap='once' AND NOT is_active AND EXISTS(SELECT 1 FROM notifications WHERE lich_id=t.id);
CREATE VIEW care_schedules AS SELECT id,user_id AS tai_khoan_id,plant_id AS cay_nguoi_dung_id,client_id,type AS hoat_dong,
 title AS tieu_de,ngay_bat_dau,gio_hen,mui_gio,loai_lap,khoang_lap,is_active AS dang_bat,den_han_luc,xoa_luc,tao_luc,cap_nhat_luc,remind_before,note,fired FROM care_tasks;
CREATE TABLE task_completions(task_id uuid NOT NULL REFERENCES care_tasks(id) ON DELETE CASCADE,date date NOT NULL,
 status text NOT NULL CHECK(status IN ('done','skipped')),done_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(task_id,date));
