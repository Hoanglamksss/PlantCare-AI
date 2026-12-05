ALTER TABLE images ALTER COLUMN tai_khoan_id DROP NOT NULL;
ALTER TABLE notifications ALTER COLUMN cay_nguoi_dung_id DROP NOT NULL,
  ALTER COLUMN lich_id DROP NOT NULL, ALTER COLUMN hen_luc DROP NOT NULL,
  ADD COLUMN category text NOT NULL DEFAULT 'schedule' CHECK(category IN ('schedule','diagnosis','community','system'));
CREATE FUNCTION notify_care_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='diagnoses' THEN
    IF NEW.trang_thai='completed' AND OLD.trang_thai IS DISTINCT FROM NEW.trang_thai THEN
      INSERT INTO notifications(tai_khoan_id,category,tieu_de,noi_dung) VALUES(NEW.tai_khoan_id,'diagnosis','Đã có kết quả kiểm tra lá','Mở Quét để xem kết quả.');
    END IF;
  ELSIF TG_TABLE_NAME='community_post_comments' THEN
    INSERT INTO notifications(tai_khoan_id,category,tieu_de,noi_dung)
      SELECT tai_khoan_id,'community','Bình luận mới',left(tieu_de,120) FROM community_posts
      WHERE id=NEW.post_id AND an_luc IS NULL AND tai_khoan_id<>NEW.tai_khoan_id;
  ELSE
    INSERT INTO notifications(tai_khoan_id,category,tieu_de,noi_dung) VALUES(NEW.id,'system','Chào mừng đến với PlantCare','Bạn có thể thêm cây đầu tiên vào vườn.');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER diagnosis_notification AFTER UPDATE OF trang_thai ON diagnoses FOR EACH ROW EXECUTE FUNCTION notify_care_event();
CREATE TRIGGER comment_notification AFTER INSERT ON community_post_comments FOR EACH ROW EXECUTE FUNCTION notify_care_event();
CREATE TRIGGER welcome_notification AFTER INSERT ON accounts FOR EACH ROW EXECUTE FUNCTION notify_care_event();
