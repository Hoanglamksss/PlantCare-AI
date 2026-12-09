# PlantCare AI

[Mở PlantCare AI](https://www.plantcare.io.vn/) · [Chatbot backend mới](docs/03-kien-truc/chatbot-supabase-moi.md) · [Pipeline chatbot và ảnh lá cũ](docs/03-kien-truc/pipeline-chat-va-anh.md) · [Cấu hình tên miền](deploy/plantcare-io-vn.md)

[Kho mã nguồn GitHub](https://github.com/Hoanglamksss/PlantCare-AI) · Nhánh chính `main`.

Ứng dụng web theo dõi cà chua, dưa leo, ớt, húng quế và bạc hà, xem dấu hiệu trên lá, trao đổi trong vườn cộng đồng và hỏi cách chăm cây tại nhà.

**Trạng thái · Chuyển xác thực sang Supabase Auth đang được nghiệm thu.** Có hồ sơ cây, nhật ký nhiều ảnh, cộng đồng nhiều bài với bình luận ảnh/trả lời/cảm xúc, hồ sơ cá nhân và trang Admin. Lịch chăm sóc lưu trên PostgreSQL, tạo thông báo trong app theo giờ Việt Nam. Bộ sàng lọc Python dựa trên vùng vàng và đốm sẫm; mô hình nhận diện từng bệnh cần dữ liệu gán nhãn và đánh giá độc lập. [Snapshot bàn giao ngắn](docs/02-phat-trien/trang-thai.md) ghi rõ bằng chứng đã có và phần còn mở.

**Giao diện.** Theo [ảnh tham chiếu responsive 10/12](docs/05-prompt/giao-dien-10-12.md): nền kem, xanh trầm, thẻ pastel bo tròn, sidebar trên PC và thanh điều hướng dưới trên điện thoại. Có Tổng quan, Cây của tôi, Lịch chăm sóc, Quét, Chuyên gia AI và Cộng đồng; Hồ sơ mở từ header, Admin chỉ hiện với tài khoản có quyền. Lịch cũ trong trình duyệt được nhập lên server bằng khóa chống trùng. [Ghi chú thiết kế](docs/05-prompt/giao-dien-18-11.md)

[API thực tế](docs/03-kien-truc/api.md) · [Cộng đồng và quyền riêng tư](docs/03-kien-truc/cong-dong.md) · [Sơ đồ bản 0.5](docs/07-so-do/README.md) · [Cách tích hợp AI](docs/03-kien-truc/tich-hop-ai.md) · [Triển khai VPS](deploy/README.md)

## Chạy bản local

Cần Node.js 22.12 trở lên và Docker Desktop đang chạy Linux containers. Tạo `.env` từ [.env.example](.env.example), đặt URL Supabase, publishable key frontend, và cấu hình các biến môi trường backend cần dùng. `SUPABASE_SECRET_KEY` chỉ ở backend, cần cho thao tác khóa/mở tài khoản từ Admin. Không đưa secret vào frontend hoặc Git. Lần dựng đầu tải các image nền và biên dịch MinIO từ bản nguồn đã ghim. Từ thư mục `plantcare-ai`, chạy:

```powershell
node scripts/setup-local.mjs
docker compose up --build -d --wait
```

- Mở [PlantCare AI](http://localhost:8080). Đăng nhập để dùng Vườn cây, Đặt lịch, Chẩn đoán, Trợ lý AI và Cộng đồng. Nút chia sẻ trong hồ sơ cây mở bài đăng có ảnh cho đúng cây đó.
- Mở [Swagger UI](http://localhost:8080/docs) hoặc [OpenAPI JSON](http://localhost:8080/openapi.json). Dùng nút **Authorize** với access token Supabase Bearer để thử API có xác thực. [Các bước kiểm tra Swagger](docs/06-kiem-thu/swagger.md)
- Smoke tests không tạo hoặc xóa người dùng. Tạo riêng tài khoản thử trong Supabase và lấy access token mới; đặt các biến `SUPABASE_TEST_OWNER_ACCESS_TOKEN`, `SUPABASE_TEST_VISITOR_ACCESS_TOKEN` và `SUPABASE_TEST_OUTSIDER_ACCESS_TOKEN` cho `smoke-local.mjs`/`smoke-community.mjs`. Lệnh ghi dữ liệu kiểm thử vào database, nên chỉ chạy trên local/staging dành riêng cho test.
- Để chạy `smoke-admin-schedules.mjs`, cần thêm `SUPABASE_TEST_ADMIN_ACCESS_TOKEN` với role trong `app_metadata.role` là `admin`. Không đặt role bằng `user_metadata` hoặc công cụ frontend. Script không cấp quyền, khóa tài khoản hay xóa dữ liệu người dùng.
- Dừng bằng `docker compose down`. Dữ liệu PostgreSQL và MinIO nằm trong Docker volumes. Tệp bí mật local được tạo trong `.secrets/` và nằm ngoài danh sách tệp Git theo dõi.

## Supabase Auth và nhắc lịch

Frontend dùng `VITE_SUPABASE_URL` và `VITE_SUPABASE_PUBLISHABLE_KEY`; backend dùng `SUPABASE_URL`. Cấu hình Custom Access Token Hook trong Supabase để đưa claim `email_verified` đã ký vào JWT nếu project chưa phát hành claim này. Đăng ký/đăng nhập/đổi mật khẩu/khôi phục mật khẩu được xử lý trực tiếp bằng Supabase Auth. Backend kiểm tra JWKS, issuer, audience, thời hạn và role đã xác minh. Thao tác khóa/mở Admin cần `SUPABASE_SECRET_KEY` chỉ ở Render/backend; không dùng secret/service key trong frontend. Xem [hợp đồng API và triển khai auth](docs/03-kien-truc/api.md).

Gửi email nhắc lịch là tính năng riêng: cấu hình `EMAIL_PROVIDER`, `EMAIL_FROM`, `RESEND_API_KEY` hoặc các biến Gmail nếu bật kênh email. Các khóa chỉ được backend đọc. Sau khi đổi biến, chạy lại `docker compose up -d --build --wait`.

Worker trong tiến trình backend kiểm tra lịch khoảng mỗi 10 giây. Nhắc trong ứng dụng luôn bật. Người dùng có thể bật email trong Hồ sơ. Với Web Push, tạo cặp khóa VAPID P-256, lưu phần riêng dưới dạng base64url vào bí mật `WEB_PUSH_PRIVATE_KEY` và đặt `WEB_PUSH_SUBJECT` theo dạng `mailto:ops@example.test` với địa chỉ liên hệ của môi trường. Backend tự suy ra phần công khai. Bật thông báo đẩy trong Hồ sơ trên HTTPS hoặc localhost. Các trình duyệt cần hỗ trợ Service Worker, Push API và quyền thông báo.

Lịch AI trong Chat chỉ tạo bản xem trước theo cây và thời tiết; người dùng chọn việc, ngày và giờ (mặc định 07:00 giờ Việt Nam) trước khi thêm vào tab Đặt lịch. Việc được lưu sẽ dùng worker/chuông hiện có; Web Push chỉ gửi nếu người dùng đã bật kênh và thiết bị còn đăng ký.

Gợi ý trong lịch dùng thời tiết khu vực do người dùng chọn. Cấu hình mô hình theo [hướng dẫn chatbot](docs/03-kien-truc/pipeline-chat-va-anh.md) để tạo gợi ý cá nhân hóa. Khi mô hình chưa khả dụng, giao diện ghi rõ nguồn hướng dẫn có sẵn.

[Danh sách nghiệm thu thủ công và lệnh kiểm tra](docs/06-kiem-thu/lich-va-xac-thuc.md) · [Migration và rollback](docs/04-du-lieu/README.md#lịch-theo-ngày-và-nhắc-việc)

## Mã nguồn

| Thành phần | Nội dung |
| --- | --- |
| [frontend](frontend/package.json) | React, Vite và Nginx phục vụ giao diện cùng origin với API |
| [backend](backend/package.json) | Express/TypeScript Modular Monolith với xác thực, hồ sơ, cây, nhật ký, cộng đồng, sàng lọc ảnh, chatbot, quản trị và lịch/thông báo |
| [Migration](docs/04-du-lieu/README.md) | `0001`–`0019` đã áp dụng gần nhất; `0020` đang là bản nháp. Gồm dữ liệu nghiệp vụ, OTP legacy giữ nguyên, lịch, thông báo và mapping Supabase Auth |
| [Docker Compose](compose.yaml) | Frontend, backend, PostgreSQL, MinIO, Python nội bộ và tác vụ khởi tạo |

Ảnh minh họa Trang chủ được tạo bằng công cụ tạo ảnh tích hợp. [Ảnh giàn dưa leo](frontend/src/assets/balcony-cucumber.webp) mô tả quả và lá trên giàn tre ở ban công có nắng. [Ảnh bộ ba cây chậu](frontend/src/assets/kitchen-garden.webp) mô tả ớt đỏ, húng quế và bạc hà ở ba khung ảnh liền nhau trong ánh sáng tự nhiên.

## Tài liệu dự án

| Thư mục | Nội dung |
| --- | --- |
| [01 · Giới thiệu](docs/01-gioi-thieu/README.md) | Tóm tắt dự án, nghiệp vụ, luồng xử lý, kiến trúc và sequence diagram |
| [02 · Quá trình phát triển](docs/02-phat-trien/README.md) | Tiến độ, các mốc, phân công và yêu cầu CLO1/CLO2 |
| [03 · Kiến trúc](docs/03-kien-truc/README.md) | Sơ đồ hệ thống, luồng chẩn đoán, [API](docs/03-kien-truc/api.md), [chatbot Supabase](docs/03-kien-truc/chatbot-supabase-moi.md) và [triển khai](docs/03-kien-truc/trien-khai.md) |
| [04 · Dữ liệu](docs/04-du-lieu/README.md) | ERD v2, [ràng buộc SQL](docs/04-du-lieu/rang-buoc.md) và vòng đời ảnh |
| [05 · Prompt cho AI agent](docs/05-prompt/README.md) | Prompt bắt đầu, phạm vi tài liệu cần đọc và cách bàn giao |
| [06 · Kiểm thử](docs/06-kiem-thu/README.md) | Swagger, luồng test, hiệu năng, phục hồi và kiểm thử chéo |
| [07 · Ảnh sơ đồ](docs/07-so-do/README.md) | PNG hệ thống, ERD, use case và sequence, kèm nguồn DOT/SVG |

## Các điểm cần duyệt

1. [Phạm vi MVP](docs/01-gioi-thieu/README.md). Bản local hiện hỗ trợ năm loài để sàng lọc dấu hiệu; mô hình phân loại bệnh vẫn là định hướng.
2. [Sơ đồ hệ thống](docs/03-kien-truc/README.md). React, Node.js Modular Monolith, PostgreSQL, Python và R2/MinIO.
3. [Sơ đồ dữ liệu](docs/04-du-lieu/README.md). Hai quyền User và Admin, hồ sơ cây thuộc User, chẩn đoán có thể gắn vào hồ sơ hoặc thực hiện riêng.
4. [Kiến trúc VPS và CI/CD](docs/03-kien-truc/trien-khai.md) cùng [kế hoạch kiểm thử](docs/06-kiem-thu/README.md). Các ngưỡng tải và phục hồi sẽ được đo trên cấu hình thử nghiệm.

AI agent bắt đầu ở [AGENTS.md](AGENTS.md), rồi mở [trạng thái bàn giao](docs/02-phat-trien/trang-thai.md). Chỉ đọc [lịch sử cũ](docs/02-phat-trien/lich-su-phien.md) khi cần truy lại quyết định; hợp đồng hiện tại ở [API](docs/03-kien-truc/api.md) và [migration](docs/04-du-lieu/README.md).
