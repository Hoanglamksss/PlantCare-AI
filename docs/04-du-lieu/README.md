# Cấu trúc dữ liệu PlantCare AI · 0.5 và phần mở rộng

PostgreSQL giữ tài khoản, danh mục, nhật ký, chẩn đoán và công việc nền. R2 giữ ảnh đã xử lý trong bucket riêng tư. Môi trường local dùng MinIO. Tên cột trong sơ đồ là tên dùng khi tạo schema. Hợp đồng JSON dùng tên camelCase.

[Ràng buộc SQL](rang-buoc.md) · [Vòng đời dữ liệu](vong-doi-du-lieu.md) · [Hợp đồng API](../03-kien-truc/api.md)

[Ảnh sơ đồ bản 0.5](../07-so-do/README.md) là snapshot lịch sử dựng ngày 19/11/2026 từ metadata PostgreSQL đã áp dụng `0001`–`0011`; sơ đồ chưa thể hiện các phần mở rộng sau đó. `0019` đã thêm cache thời tiết. Ngày 07/12/2026 xác minh log Render đã áp dụng `0020`, thêm vị trí trồng và JSON phân tích AI. Truy vấn chỉ đọc metadata Supabase xác nhận `plants.external_id` cùng unique index theo chủ đã tồn tại. Kết quả kiểm tra ghi ở [trạng thái](../02-phat-trien/trang-thai.md). [Bản nháp thiết kế cũ](du-thao/README.md) chỉ để tham khảo lịch sử.

Các migration bổ sung sau ERD v2 gồm [0002](../../backend/migrations/0002_community.sql) cho cộng đồng, [0003](../../backend/migrations/0003_symptom_screening.sql) cho kết quả sàng lọc, [0004](../../backend/migrations/0004_home_crops.sql) cho ba loài cây và [0005](../../backend/migrations/0005_journal_photos.sql) cho nhật ký ảnh. [0006](../../backend/migrations/0006_journal_gallery.sql) chuyển ảnh cũ từ `care_logs.anh_id` sang `care_log_photos`. Khóa ngoại ghép giữ ghi chú và từng ảnh cùng chủ, vị trí từ 0 đến 3 xác định thứ tự.

[0007](../../backend/migrations/0007_community_history.sql) thêm tùy chọn chia sẻ lịch sử vào bài của cây. Lịch sử cộng đồng đọc trạng thái mới nhất từ cây, ghi chú và các lần sàng lọc đã gắn qua `diagnoses.cay_nguoi_dung_id`. [0008](../../backend/migrations/0008_profile.sql) thêm `account_profiles`, mỗi tài khoản có tối đa một hồ sơ và một ảnh đại diện cùng chủ. Bucket vẫn giữ ảnh riêng tư.

| Migration | Thay đổi |
| --- | --- |
| [0009 · Cộng đồng nhiều bài](../../backend/migrations/0009_community_posts.sql) | Sáu bảng: `community_posts`, `community_post_comments`, `community_post_reactions`, `community_comment_likes`, `community_post_photos`, `community_comment_photos`. Chuyển bài/bình luận cũ, giữ quyền tổng ở `community_plant_posts`. |
| [0010 · Quản trị](../../backend/migrations/0010_admin.sql) | Mở rộng CHECK audit cho khóa/mở tài khoản, cấp Admin và ẩn/hiện bài; thêm chỉ mục thời gian. Không tạo mật khẩu hoặc Admin mặc định. |
| [0011 · Lịch và thông báo](../../backend/migrations/0011_schedules.sql) | `care_schedules` và `notifications`, khóa ngoại ghép cùng chủ, chống trùng nhập local và nhắc lịch, chỉ mục đến hạn/chưa đọc. |
| [0012 · Chat và xác minh](../../backend/migrations/0012_chat_and_email_verification.sql) | Lưu lịch sử chat, mã OTP xác minh email và thời điểm xác minh tài khoản. |
| [0013 · OTP theo mục đích](../../backend/migrations/0013_account_email_challenges_and_chat_plants.sql) | Thêm challenge đăng ký/đổi email/khôi phục mật khẩu và cây đính kèm trong chat. |
| [0014 · Hạn mức OTP](../../backend/migrations/0014_otp_limits.sql) | Lưu lịch sử gửi theo HMAC email để áp dụng giới hạn dùng chung giữa tiến trình. |
| [0015 · Inbox](../../backend/migrations/0015_inbox.sql) | Thêm loại thông báo, thông báo hệ thống/chẩn đoán/cộng đồng và cho phép ảnh tách chủ khi tài khoản bị xóa. |
| [0016 · Lịch theo lần](../../backend/migrations/0016_care_tasks.sql) | Đổi bảng vật lý thành `care_tasks`, giữ view tương thích `care_schedules`, thêm `task_completions` theo ngày. |
| [0017 · Kênh nhắc](../../backend/migrations/0017_delivery.sql) | Thêm tùy chọn email, thiết bị Push và hàng đợi chuyển phát có retry. |
| [0018 · Supabase Auth](../../backend/migrations/0018_supabase_auth.sql) | Thêm `accounts.supabase_user_id` duy nhất và cho phép password hash cũ là `NULL` cho JIT user mới. Không xóa bảng/dữ liệu cũ. |
| [0019 · Cache thời tiết](../../backend/migrations/0019_weather_cache.sql) | Lưu cache theo khu vực và backoff theo nhà cung cấp trong PostgreSQL để dùng qua lần khởi động lại; chỉ lưu dữ liệu tạm thời. |
| [0020 · Vị trí cây và kết quả AI](../../backend/migrations/0020_plant_location_and_ai_analysis.sql) | Đã áp dụng trên Render; thêm `user_plants.vi_tri` và `diagnoses.ket_qua_ai`. Readiness kiểm tra cả hai cột. |

Schema Supabase ngoài PostgreSQL của PlantCare dùng [SQL thêm `plants.external_id`](supabase-plants-external-id.sql). File backfill `external_id` từ `id`, sau đó tạo unique index `(user_id, external_id)` để đồng bộ cây theo chủ tài khoản. Ngày 07/12/2026, truy vấn metadata chỉ đọc xác nhận cột `text NOT NULL`, unique index `plants_user_external_key` và RLS đã có trên production; không chạy lại SQL.

Xóa lịch sử chat qua Supabase SDK cần DELETE policy cho chủ sở hữu trên `conversations` và `messages`. Metadata production ngày 07/12/2026 xác nhận `plants`, `conversations`, `messages`, `feedback` đều bật RLS và có policy `own_rows FOR ALL`, với `USING` và `WITH CHECK` bằng `user_id = auth.uid()`. `user_id` của các bảng chat mặc định `auth.uid()`; khóa ngoại messages → conversations và feedback → messages có `ON DELETE CASCADE`. [SQL DELETE bổ sung](supabase-chat-history-delete.sql) không cần chạy trên cấu hình này. Chưa kiểm thử hành vi bằng hai tài khoản staging.

## Sơ đồ nền tảng ERD v2 rút gọn

```mermaid
erDiagram
    ACCOUNTS ||..o{ SESSIONS : "đăng nhập"
    ACCOUNTS ||..o{ USER_PLANTS : "sở hữu"
    ACCOUNTS ||..o{ IMAGES : "sở hữu"
    ACCOUNTS ||..o{ DIAGNOSES : "yêu cầu"
    ACCOUNTS ||--o{ DELETED_DIAGNOSIS_KEYS : "giữ khóa gửi lại"
    ACCOUNTS o|..o{ DISEASE_GUIDES : "duyệt phiên bản"
    ACCOUNTS o|..o{ ADMIN_AUDIT_LOGS : "thao tác"
    PLANT_SPECIES ||..o{ USER_PLANTS : "phân loại"
    PLANT_SPECIES ||..o{ DISEASES : "có nhãn bệnh"
    PLANT_SPECIES ||..o{ DIAGNOSES : "được chọn"
    USER_PLANTS ||..o{ CARE_LOGS : "có nhật ký"
    USER_PLANTS o|..o{ DIAGNOSES : "gắn với cây"
    DISEASES ||..o{ DISEASE_GUIDES : "có hướng dẫn"
    DISEASES o|..o{ DIAGNOSES : "được dự đoán"
    DISEASE_GUIDES o|..o{ DIAGNOSES : "làm căn cứ"
    IMAGES ||--o| DIAGNOSES : "ảnh đầu vào"
    DIAGNOSES ||--|| DIAGNOSIS_JOBS : "xử lý nền"

    ACCOUNTS {
        uuid id PK
        text email UK
        text mat_khau_bam
        text vai_tro
        timestamptz yeu_cau_xoa_luc
    }
    SESSIONS {
        uuid id PK
        uuid tai_khoan_id FK
        text token_bam UK
        timestamptz het_han_luc
        timestamptz thu_hoi_luc
    }
    ADMIN_AUDIT_LOGS {
        uuid nguoi_thuc_hien_id FK
        text hanh_dong
        text loai_doi_tuong
        uuid doi_tuong_id
        timestamptz xay_ra_luc
    }
    PLANT_SPECIES {
        uuid id PK
        text ma UK
        text ten_vi
        boolean dang_hoat_dong
    }
    USER_PLANTS {
        uuid id PK
        uuid tai_khoan_id FK
        uuid loai_cay_id FK
        text biet_danh
        text vi_tri
        text ghi_chu
        date ngay_trong
        timestamptz luu_tru_luc
    }
    CARE_LOGS {
        uuid id PK
        uuid cay_nguoi_dung_id FK
        text hoat_dong
        text ghi_chu
        timestamptz xay_ra_luc
    }
    DISEASES {
        uuid id PK
        uuid loai_cay_id FK
        text ma
        text ten_vi
        boolean dang_hoat_dong
    }
    DISEASE_GUIDES {
        uuid id PK
        uuid benh_id FK
        uuid nguoi_duyet_id FK
        int phien_ban
        text trang_thai
        text huong_dan
        text nguon_url
        timestamptz xuat_ban_luc
    }
    IMAGES {
        uuid id PK
        uuid tai_khoan_id FK
        text khoa_doi_tuong UK
        text loai_mime
        int kich_thuoc_byte
        text trang_thai_luu_tru
        timestamptz thu_xoa_lai_luc
    }
    DIAGNOSES {
        uuid id PK
        uuid tai_khoan_id FK
        uuid loai_cay_chon_id FK
        uuid cay_nguoi_dung_id FK
        uuid anh_id FK, UK
        uuid benh_du_doan_id FK
        uuid huong_dan_id FK
        text khoa_idempotency_bam
        text request_bam
        text trang_thai
        text ket_qua
        numeric do_tin_cay
        text phien_ban_mo_hinh
        text ma_loi
        jsonb ket_qua_ai
        timestamptz tao_luc
        timestamptz hoan_tat_luc
    }
    DIAGNOSIS_JOBS {
        uuid chan_doan_id PK, FK
        int so_lan_thu
        timestamptz kha_dung_luc
        timestamptz het_han_thue_luc
        uuid token_nhan
    }
    DELETED_DIAGNOSIS_KEYS {
        uuid tai_khoan_id PK, FK
        text khoa_idempotency_bam PK
        timestamptz het_han_luc
    }
```

## Ràng buộc nghiệp vụ

| Nhóm | Quy tắc |
| --- | --- |
| Tài khoản | Email chuẩn hóa và duy nhất; `supabase_user_id` nullable/unique ánh xạ Supabase Auth. `mat_khau_bam` legacy giữ nguyên, có thể NULL cho JIT user mới. `vai_tro` là bản chiếu `user`/`admin`; quyền nguồn chỉ lấy từ `app_metadata.role` đã xác minh. Bảng phiên legacy giữ nguyên nhưng không còn dùng xác thực. |
| Cây và nhật ký | Lấy `tai_khoan_id` từ phiên. Tra nhật ký qua cây thuộc chủ sở hữu. Loài của cây giữ cố định từ lúc tạo. Khi ngừng theo dõi, lưu thời điểm lưu trữ để giữ lịch sử. |
| Ảnh và chẩn đoán | `anh_id`, `tai_khoan_id` và `loai_cay_chon_id` bắt buộc. `UNIQUE (anh_id)` giữ mỗi ảnh thuộc tối đa một chẩn đoán. Khóa ngoại ghép kiểm tra ảnh cùng chủ. Khi có `cay_nguoi_dung_id`, khóa ngoại ba cột kiểm tra cây cùng chủ và đúng loài. Chẩn đoán riêng để trống `cay_nguoi_dung_id`. |
| Danh mục và hướng dẫn | Mã bệnh duy nhất theo loài. Số phiên bản duy nhất theo bệnh. Tối đa một hướng dẫn đang xuất bản cho mỗi bệnh. Khi xuất bản bản mới, chuyển bản đang dùng sang `retired` trong cùng giao dịch. Giữ bản đã xuất bản để truy lại lịch sử. |
| Kết quả | `completed` có kết quả, điểm mô hình từ 0 đến 1 và phiên bản mô hình. Chỉ kết quả `disease` có bệnh dự đoán. Khóa ngoại ghép ràng buộc bệnh thuộc loài đã chọn và hướng dẫn thuộc đúng bệnh. `failed` có mã lỗi. `completed` và `failed` có thời điểm kết thúc. `ket_qua_ai` là JSON tùy chọn từ chatbot, được kiểm tra cấu trúc ở API và không được thay bằng lời khuyên mẫu khi model lỗi. |
| Công việc nền | `chan_doan_id` vừa là khóa chính vừa là khóa ngoại. Tạo job cùng giao dịch với chẩn đoán và giữ job qua các trạng thái kết thúc để có thể thử lại trên cùng dòng. Worker chỉ nhận job đủ điều kiện theo trạng thái và thời điểm khả dụng. |
| Gửi lại | Khóa chống trùng duy nhất theo tài khoản. `request_bam` được tính từ ảnh đầu vào, `speciesCode` và `plantId`. Cùng khóa và nội dung trả cùng ID. Cùng khóa khác nội dung trả `409`. Khóa của chẩn đoán vừa xóa trả `410` trong 24 giờ. |
| Nhật ký quản trị | Ghi người thực hiện, hành động, loại và mã đối tượng, thời điểm. Cặp hành động và loại đối tượng theo danh sách cố định. `doi_tuong_id` có thể tham chiếu các danh mục khác nhau nên log vẫn tồn tại sau khi đối tượng bị xóa. Nếu xóa tài khoản Admin, đặt `nguoi_thuc_hien_id` về `NULL`. |
| Bài cộng đồng | Nhiều bài thuộc một cây và cùng chủ qua FK ghép; một cảm xúc mỗi tài khoản/bài. `an_luc` độc lập với quyền chia sẻ tổng và sự đồng ý lịch sử. |
| Bình luận và ảnh | Trả lời tham chiếu cùng bài qua `(parent_id,post_id)`; xóa cha xóa nhánh con. Thích duy nhất theo tài khoản/bình luận. Ảnh ghép đúng chủ, thứ tự 0–3; khi gỡ ảnh ghi `pending_delete`. |
| Lịch và thông báo | Rule cùng chủ cây, UTC+7 cố định; `client_id` duy nhất theo tài khoản khi có. Thông báo duy nhất `(lich_id,hen_luc)`, FK ghép giữ lịch/cây/tài khoản cùng chủ. `task_completions` lưu trạng thái từng ngày; không có bảng occurrence riêng. |

`DIAGNOSIS_FEEDBACK` thuộc giai đoạn 2. Khi triển khai, giới hạn một phản hồi của chủ cho mỗi chẩn đoán. Việc dùng phản hồi làm nhãn huấn luyện cần kết quả thẩm định `chap_nhan` và quyền sử dụng dữ liệu tương ứng.

## Chỉ mục ban đầu

- Danh sách cây theo `(tai_khoan_id, luu_tru_luc)` và nhật ký theo `(cay_nguoi_dung_id, xay_ra_luc DESC, id DESC)`.
- Lịch sử nhận diện theo `(tai_khoan_id, tao_luc DESC, id DESC)` và `(cay_nguoi_dung_id, tao_luc DESC, id DESC)`.
- Phiên theo `tai_khoan_id` để thu hồi. Phiên và khóa gửi lại sau xóa theo `het_han_luc` để dọn hết hạn. Ảnh chờ xóa theo `thu_xoa_lai_luc` với điều kiện `trang_thai_luu_tru = 'pending_delete'`.
- Job theo `kha_dung_luc` và `het_han_thue_luc`. Chẩn đoán theo trạng thái để nhận việc và đếm sức chứa. Đo truy vấn với dữ liệu thử trước khi chốt chỉ mục migration.

## Quan hệ bổ sung trong 0.5

```mermaid
erDiagram
    ACCOUNTS ||--o{ COMMUNITY_POSTS : "viết"
    USER_PLANTS ||--o{ COMMUNITY_POSTS : "có nhiều bài"
    USER_PLANTS ||--o| COMMUNITY_PLANT_POSTS : "quyền chia sẻ tổng"
    COMMUNITY_POSTS ||--o{ COMMUNITY_POST_COMMENTS : "thảo luận"
    COMMUNITY_POST_COMMENTS o|--o{ COMMUNITY_POST_COMMENTS : "trả lời cùng bài"
    COMMUNITY_POSTS ||--o{ COMMUNITY_POST_REACTIONS : "cảm xúc"
    COMMUNITY_POST_COMMENTS ||--o{ COMMUNITY_COMMENT_LIKES : "được thích"
    COMMUNITY_POSTS ||--o{ COMMUNITY_POST_PHOTOS : "tối đa 4"
    COMMUNITY_POST_COMMENTS ||--o{ COMMUNITY_COMMENT_PHOTOS : "tối đa 4"
    IMAGES ||--o| COMMUNITY_POST_PHOTOS : "đính kèm"
    IMAGES ||--o| COMMUNITY_COMMENT_PHOTOS : "đính kèm"
    ACCOUNTS ||--o{ CARE_SCHEDULES : "đặt lịch"
    USER_PLANTS ||--o{ CARE_SCHEDULES : "có lịch"
    CARE_SCHEDULES ||--o{ NOTIFICATIONS : "đến hạn"
    ACCOUNTS ||--o{ NOTIFICATIONS : "nhận"
    USER_PLANTS ||--o{ NOTIFICATIONS : "nhắc chăm"
```

Sơ đồ trên rút gọn để đọc quan hệ. Danh sách đầy đủ cột, khóa ghép, CHECK, trigger và hành vi xóa nằm trong migration. Bài cũ chuyển sang `community_posts`, bình luận chuyển sang `community_post_comments`; bảng cũ còn hỗ trợ tương thích. `legacy_feed` phân biệt bài kế thừa với cây chỉ dùng làm quyền tổng cho bài mới. Trigger đồng bộ đường chia sẻ cũ và đánh dấu ảnh bị gỡ để dọn.

### Lịch đã triển khai

`care_tasks` là bảng vật lý lưu chủ/cây, `client_id`, loại việc, tiêu đề, ngày bắt đầu, giờ hẹn, `mui_gio`, loại/khoảng lặp, trạng thái bật, `den_han_luc`, `remind_before`, ghi chú và thời điểm xóa mềm. View tương thích `care_schedules` giữ tên cột cũ cho các truy vấn/consumer chưa chuyển. `start_at` và `recurrence_rule` là cột generated. Múi giờ cố định `Asia/Ho_Chi_Minh`; loại lặp gồm once/daily/weekly/monthly, khoảng lặp 1–365. Unique `(tai_khoan_id,client_id)` chống trùng khi chuyển dữ liệu trình duyệt.

`notifications` lưu chủ/cây/lịch, thời điểm dự kiến, tiêu đề/nội dung và thời điểm tạo/đọc. Unique `(lich_id,hen_luc)` chống một lần nhắc bị tạo hai lần. Worker tạo thông báo và tiến lịch trong cùng giao dịch. Lưu trữ cây hoặc khóa tài khoản làm worker bỏ qua; không xóa lịch sử thông báo chỉ vì tạm dừng/xóa mềm lịch.

`task_completions(task_id,date)` lưu trạng thái `done`/`skipped` và thời điểm thao tác; xóa trạng thái mở lại công việc. API mở rộng rule thành từng ngày theo khoảng truy vấn, không lưu một hàng occurrence cho mỗi lần lặp. Kênh email và Push dùng `reminder_preferences`, `push_devices`, `reminder_deliveries`; thông báo đã đọc không được hiểu là hoàn thành chăm sóc. Không tự sinh care log khi hoàn tất. [API thực tế](../03-kien-truc/api.md)

Migration 0012 thêm chat_turns (theo tài khoản, tham chiếu lượt sàng lọc có thể xóa), email_verification_codes (mã HMAC cũ, hiện không còn được sử dụng) và accounts.email_xac_minh_luc.

Migration 0013 thêm account_email_challenges (OTP theo mục đích, email và tài khoản khi đổi địa chỉ) và chat_turns.plant_id tham chiếu user_plants; backend kiểm tra chủ sở hữu trước khi đọc ngữ cảnh.

## Lịch theo ngày và nhắc việc

| Migration | Thay đổi |
| --- | --- |
| 0014 | Cho phép OTP đặt lại mật khẩu. otp_send_history lưu HMAC địa chỉ và thời điểm gửi để áp dụng cửa sổ 60 giây và 1 giờ. Trường xác thực tài khoản hiện hành là accounts.email_xac_minh_luc, API phiên trả emailVerifiedAt |
| 0015 | Thêm loại thông báo và liên kết lịch/cây tùy chọn. Trigger cho tài khoản mới, kết quả chẩn đoán và bình luận mới. Ảnh chờ xóa có thể tách chủ tài khoản để worker xóa object sau khi xóa tài khoản |
| 0016 | Chuyển bảng cũ thành care_tasks, giữ nguyên id, các khóa ngoại và lịch hiện có. View care_schedules duy trì đường đọc/ghi cũ. start_at và recurrence_rule suy ra từ quy tắc theo UTC+7. task_completions khóa chính (task_id,date), phân biệt done và skipped |
| 0017 | reminder_preferences lưu tùy chọn email. push_devices lưu endpoint theo thiết bị. reminder_deliveries lưu từng lượt chuyển phát, lease và số lần thử. Khi xóa thông báo hoặc thiết bị, các lượt liên quan được thu hồi |
| 0018 | accounts.supabase_user_id liên kết tài khoản PostgreSQL với UUID `sub` của Supabase Auth, có UNIQUE constraint. `mat_khau_bam` có thể NULL cho tài khoản JIT. Các bảng OTP/session cũ và dữ liệu liên quan được giữ nguyên, không còn dùng để xác thực request |
| 0019 | weather_cache lưu bản ghi theo khu vực và nhà cung cấp; weather_provider_backoff lưu thời hạn chờ theo nhà cung cấp. Đây là cache vận hành, không chứa dữ liệu người dùng |

### Quay lui

Dùng bản sao staging để diễn tập. Sao lưu trước khi đổi phiên bản. Script down loại bỏ thông tin chỉ có trong schema mới, gồm trạng thái từng lần lặp, cài đặt nhắc và loại thông báo mới. Nhắc mặc định và lịch cũ được giữ. Các loại công việc mới chuyển về custom.

Chờ worker thu dọn hết ảnh không có chủ trước khi quay lui 0015. Dừng backend/worker để ngăn ghi mới. Có thể chạy down `0019_weather_cache.sql` trước khi quay lui backend; thao tác chỉ xóa cache thời tiết và trạng thái backoff. Với các mốc cũ, chạy từng tệp trong `backend/migrations/down` theo thứ tự 0017, 0016, 0015, 0014. Ví dụ với Compose local, lệnh dưới đây chạy rollback 0017. Thay tên bằng tệp của từng mốc còn lại rồi chạy ứng dụng của phiên bản đích.

```powershell
Get-Content -Raw -Encoding utf8 backend/migrations/down/0017_delivery.sql | docker compose exec -T postgres psql -U plantcare -d plantcare -v ON_ERROR_STOP=1
```

Mỗi tệp down chạy trong giao dịch và xóa đúng mục trong schema_migrations. Chỉ khởi động lại migrator của bản mới khi muốn nâng cấp trở lại.

Không có rollback SQL cho `0018`: xóa cột mapping sẽ làm mất liên kết Supabase và không an toàn sau khi phát sinh tài khoản mới. Khi cần quay lui phiên bản ứng dụng, giữ migration và schema `0018`; không khôi phục backend auth cũ nếu đã có tài khoản/JWT Supabase hoạt động mà chưa có kế hoạch chuyển đổi được duyệt.
