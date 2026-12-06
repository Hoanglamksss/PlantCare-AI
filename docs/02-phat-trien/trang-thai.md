# Trạng thái bàn giao

**06/12/2026 · Đã thêm fallback thời tiết production.** Commit `9ec9ddf` đã push lên `main`. Backend dùng cache PostgreSQL riêng cho từng provider/khu vực; Open-Meteo 429 chuyển sang MET Norway, tôn trọng `Retry-After`, còn MET Norway được cache ít nhất 3 giờ và tái xác thực theo `Last-Modified` khi có. Render `/health/live` và `/health/ready` trả 200; readiness kiểm tra cả hai bảng migration `0019`. Vercel phục vụ bundle có attribution MET Norway/CC BY 4.0. Backend typecheck/build, frontend build và 5 test thời tiết đạt. Chưa xác minh request thời tiết bằng phiên đăng nhập thật; bước kế là đăng nhập, chọn khu vực và xác nhận phản hồi `provider`/log provider. Custom Access Token Hook, cấp Admin và xoay các khóa đã chia sẻ vẫn còn mở. [Lịch sử các phiên](lich-su-phien.md) · [Quyết định](quyet-dinh.md) · [Mục lục](../../README.md)

## Đã có trong mã nguồn

- React/Vite, Express/TypeScript Modular Monolith, PostgreSQL, Python và MinIO/S3/R2; Supabase Auth Bearer JWT, kiểm tra JWKS/issuer/audience/expiry, Origin và quyền User/Admin. Sàng lọc Python hiện dựa trên vùng vàng/đốm sẫm, chưa phải mô hình phân loại từng bệnh.
- Cây riêng, nhật ký tối đa bốn ảnh, lịch sử kiểm tra và quyền chia sẻ lịch sử chủ động. Cộng đồng mới có nhiều bài trên một cây, ngày/ghi chú/ảnh, sửa/xóa, ba cảm xúc, bình luận ảnh, trả lời phân cấp và thích bình luận. Bài mới mặc định không chia sẻ lịch sử. [API cộng đồng](../03-kien-truc/cong-dong.md)
- Trang Admin tìm tài khoản/bài đăng, khóa hoặc mở tài khoản và ẩn/hiện bài đăng; backend chỉ cấp quyền theo `app_metadata.role` trong JWT đã xác minh. Thao tác khóa/mở yêu cầu cấu hình `SUPABASE_SECRET_KEY`, đồng bộ trạng thái Supabase/PostgreSQL và ghi audit. Không thể khóa chính Admin đang dùng hoặc Admin hoạt động cuối cùng.
- Hồ sơ mở đúng qua `#profile` và liên kết `#settings` cũ; thay đổi/xóa ảnh đại diện đồng bộ lại trên giao diện. Chỉ bỏ avatar trùng cạnh lời chào Trang chủ, vẫn giữ ảnh ở header và Hồ sơ. Thay email/mật khẩu do Supabase Auth quản lý.
- Đăng ký, xác minh email, đăng nhập, đăng xuất và khôi phục mật khẩu dùng Supabase Auth dùng chung cho app/chatbot. Backend tạo/liên kết tài khoản PostgreSQL theo JWT đã xác minh; tính năng chính yêu cầu claim `email_verified`. [API và cấu hình Supabase Auth](../03-kien-truc/api.md)
- Lịch chăm sóc lưu ở PostgreSQL, mở rộng occurrence theo ngày, hỗ trợ hoàn tất/bỏ qua, ghi chú, nhắc trước, gợi ý thời tiết và kênh email/Web Push khi được cấu hình. Worker tạo thông báo trong app theo giờ Việt Nam UTC+7; nhập lịch cũ dùng `clientId` chống trùng. [API](../03-kien-truc/api.md)
- Giao diện có token sáng/tối, điều hướng 5 mục, sidebar desktop, trạng thái loading/rỗng/lỗi/offline, Supabase Auth, Hồ sơ, Thông báo và cập nhật Home/Quét/Chat/Cộng đồng.
- Chuỗi migration trong mã là `0001`–`0019`. `0019` thêm cache thời tiết và backoff nhà cung cấp; rollback `0019` chỉ xóa cache. Render readiness trả 200 với kiểm tra hai bảng cache. `0018` không có rollback vì sẽ xóa mapping/tài khoản Supabase mới. [Dữ liệu và ràng buộc](../04-du-lieu/README.md)

## Bằng chứng

- 06/12/2026 · Render ghi `WEATHER_UNAVAILABLE` cho request `fc40b6a4-7bf9-4d19-be13-88e6e51731d7`; handler cũ bỏ mất lỗi gốc và chỉ chờ 4,5 giây. Đã triển khai commit `9f3297e` với timeout 8 giây, một lần retry có giới hạn và log nguyên nhân chuẩn hóa kèm request ID. Render `Live`, health endpoints trả 200; typecheck/build và 2 test retry/429 đạt. Probe Open-Meteo từ máy phát triển trả 200, nhưng chưa xác nhận request đã đăng nhập qua UI.
- 06/12/2026 · Commit `9ec9ddf` thêm fallback MET Norway, cache PostgreSQL tách theo provider/khu vực, backoff Open-Meteo theo `Retry-After`, conditional request và attribution trên UI. Render health live/ready trả 200; Vercel bundle `index-D0sGwGM8.js` có tên provider và liên kết giấy phép. Backend typecheck/build, frontend build và 5 test fallback/cache/retry đạt. Chưa kiểm tra endpoint bằng session thật; không dùng Supabase/Render secrets trong probe.
- 06/12/2026 · Render backend trước đó thoát vì thiếu `COMMUNITY_ALIAS_SECRET`. Đã tạo secret ngẫu nhiên 32 byte trực tiếp trong Render, deploy lại commit `d4c8ae7` đạt trạng thái `Live`; `/health/live` và `/health/ready` đều trả `200 {"status":"ok"}`. Không lưu giá trị secret vào Git.
- 06/12/2026 · Chẩn đoán 401 production: Vercel trước đó phục vụ `index-G7xbOVuc.js` từ `main` cũ, nơi app gọi `/auth/me` bằng cookie phiên cũ; hợp đồng backend hiện tại dùng Bearer Supabase. Fast-forward `main` lên `d11b2ed`; Vercel sau đó phục vụ `index-CoGeTxof.js`. Kiểm tra browser session mới ở trạng thái guest xác nhận không phát sinh request `/api/v1/auth/me`; `/health/ready` backend trả 200. Người dùng cần đăng nhập lại để tạo Supabase session mới; chưa kiểm tra đăng nhập bằng tài khoản thật trong browser.
- 06/12/2026 · Ảnh console mới cho thấy session lưu cũ bị `/auth/me` từ chối, sau đó refresh Supabase gặp `over_request_rate_limit`. Đã gộp refresh concurrent, xóa session local khi refresh bị lỗi hoặc token mới vẫn 401, và gộp yêu cầu `/auth/me` trùng lúc khởi động (bỏ xử lý `INITIAL_SESSION` trùng với `getSession`). Vercel phục vụ `index-F4vzf1ew.js`; Playwright trên production với session giả và phản hồi 401/429 giả ghi nhận đúng một `/auth/me`, một refresh, session bị xóa và UI về guest. Không gửi request thử nghiệm tới Supabase thật. Người dùng cần đăng nhập lại; chưa xác minh tài khoản thật.

- 06/12/2026 · `plant-bot/server.js` đã hỗ trợ hỏi theo `plantId`, kiểm tra cây trước khi tạo hội thoại và trả các lời nhắc vừa lưu kèm ID. Kiểm tra cú pháp và 8 ca qua router Express với Supabase/Gemini giả lập đều đạt, gồm cả hỏi tiếp và lỗi đọc/ghi. Bước tiếp theo trên staging là xác nhận cột `conversations.plant_id` nhận UUID hoặc `null`, quyền đọc cây qua RLS và ID trong phản hồi tạo lịch.

- 06/12: chuyển frontend/backend sang một Supabase Auth, Bearer JWT, JIT provisioning, Admin claim `app_metadata.role`, cập nhật OpenAPI, hướng dẫn deploy và smoke scripts. `frontend npm run build`, `backend npm run typecheck/build`, `node --test scripts/test-care-logic.mjs` (5/5), `node --check` smoke/domain scripts và `docker compose config --quiet` đạt. Kiểm tra OpenAPI sau chuyển Origin header và xác minh không còn cấu hình `COOKIE_SECURE` cũ; dùng `HTTPS_ONLY` cho chính sách HTTPS. Smoke/API auth thật chưa chạy vì chưa có Supabase staging URL, tài khoản test/token; migration `0018` chưa áp dụng. Không dùng production và không xóa dữ liệu.

- 06/12: sửa điều kiện `visiblePage` để tài khoản chưa xác thực thoát Hồ sơ về Home; ẩn dashboard gọi API cây/lịch khi chưa xác thực. Lỗi 404 của `/profile` và `/profile/stats` giờ nêu rõ endpoint/backend cần triển khai. `npm run build` đạt; kiểm tra trình duyệt với phiên chưa xác thực và API hồ sơ mock 404 xác nhận Home mở được, banner xác thực hiện, dashboard riêng tư không gọi. Chưa xác minh request ID `76618bc9-31eb-4153-be58-a362a1ba0457` trên server deploy.

- 05/12: thay UI chat cũ bằng Supabase Auth riêng, SSE streaming, lịch sử/feedback, nén ảnh và luồng mirror cây theo UUID để tạo nhắc việc. Giữ nguyên backend, migration, Garden/PostgreSQL và cấu hình model server cũ. `npm run build` đạt; không kiểm tra live vì URL/key dự án mới còn là placeholder. Thông báo trình duyệt chỉ best-effort khi trang mở; cần CORS và xác nhận RLS/schema Supabase trước khi nghiệm thu. [Thiết kế, cấu hình và checklist](../03-kien-truc/chatbot-supabase-moi.md)

- 05/12: Đóng gói DM Sans và Lora local với Latin/Latin Extended; Lora dùng cho tiêu đề lớn, DM Sans giữ cho nội dung và UI. Frontend build/typecheck đạt; Home và Đăng nhập không tràn ngang ở 360, 768, 1280 px. Các tab đã đăng nhập chưa được kiểm tra lại bằng mắt sau thay đổi chữ.

- 24/11: Đã bổ sung câu trả lời theo cây đính kèm cho tình trạng hôm nay, triệu chứng, cách chăm, thời điểm ra quả và thu hoạch. Kết quả cũ hiển thị kèm ngày. Backend và frontend đã build thành công. Bộ kiểm tra qua router với dữ liệu giả đã xác nhận đổi cây, bỏ đính kèm, từ chối sai chủ và hiểu câu hỏi tiếp về hoa. [Luồng chatbot](../03-kien-truc/pipeline-chat-va-anh.md#luồng-chatbot)

- 23/11: image backend cho Render Free đóng gói Python và chạy sàng lọc trên loopback. Tính năng ảnh online cần biến S3 của bucket Cloudflare R2 riêng tư. [Cấu hình Render và R2](../../deploy/plantcare-io-vn.md#sàng-lọc-ảnh-trên-render)

- 20/11: thêm `backend/start-render.sh` vào image. Trên Render, đặt Docker Command là `/bin/sh /app/start-render.sh` để migration thành công trước khi mở HTTP, tránh phụ thuộc cách Render xử lý dấu nháy. Kiểm tra runtime trên Render cần xem log lần deploy tiếp theo.

- Git local dùng nhánh `main`, remote `origin` trỏ [Hoanglamksss/PlantCare-AI](https://github.com/Hoanglamksss/PlantCare-AI). Bí mật `.secrets/`, `.env*`, bản sao lưu, thư viện và kết quả build được loại khỏi Git.

- Root xác nhận frontend/backend TypeScript, build Docker và `smoke-local.mjs` đạt trên Compose local; đã áp dụng migration `0001`–`0011`.
- `node scripts/smoke-community.mjs` đã đạt với Compose local theo kết quả backend agent ngày 19/11: CRUD/nhiều ảnh, phân trang, cảm xúc, bình luận ảnh/trả lời/thích, sai chủ/CSRF và thu hồi quyền lịch sử/ảnh.
- `node scripts/smoke-admin-schedules.mjs` đạt theo kết quả platform agent: Admin/CSRF, thu hồi phiên, kiểm duyệt, lịch/chống nhập trùng, worker đồng thời và thông báo riêng, tháng nhuận/cuối tháng. [Biên bản](../06-kiem-thu/bien-ban.md)
- Trình duyệt đã kiểm tra Hồ sơ, Admin tìm/ẩn/hiện bài, bài đăng và bình luận ảnh, lịch lưu qua tải lại, chuông nhắc/đã đọc và Swagger 0.5 gọi `/notifications` trả 200. Bố cục rộng 1280 px và cộng đồng hẹp 480 px không tràn ngang; khung chụp có hai lề 144 px ở màn rộng. [Ảnh bằng dữ liệu giả](../06-kiem-thu/anh-0.5/README.md)
- Cấu hình production đã qua kiểm tra Compose/Nginx với chứng chỉ giả, shell/YAML và các tình huống chạy lại/thất bại bằng fixture. [Runbook VPS/R2](../../deploy/README.md). Chưa chạy VPS, R2 thật, GitHub publish hoặc đo tải production.
- [Sơ đồ PNG/SVG/DOT 0.5](../07-so-do/README.md) đã dựng từ PostgreSQL `0001`–`0011`: 25 bảng gồm 24 bảng nghiệp vụ và bảng migration. Có use case, hệ thống và sequence ảnh/cộng đồng/lịch/quản trị; bản nháp 08 gắn nhãn lịch sử.

## Bước tiếp theo

7. 06/12/2026 · Kiểm tra external vận hành: backend chính `https://plantcare-ai-r5z3.onrender.com/health/live` và `/health/ready` trả `{"status":"ok"}`; tên miền [www.plantcare.io.vn](https://www.plantcare.io.vn/) gọi API Bearer/lọc Origin thành công bằng script domain. Chatbot `https://plant-bot-1.onrender.com` đã chuyển từ HTTP 503 sang trả "Plant bot đang chạy"; JWKS của Supabase trả danh sách key ES256 thành công.
8. Cấu hình production đã cập nhật URL Supabase `ezkmucjkerzinndspeay.supabase.co`, URL chatbot `plant-bot-1.onrender.com`, publishable key và hai origin frontend vào mẫu môi trường. Publishable key đã lưu tại `frontend/.env.production` (được Git bỏ qua); frontend build/typecheck production đạt.
9. 06/12/2026 · Render backend/chatbot đã deploy live; migration `0018` chạy qua entrypoint backend. Vercel production đã được cập nhật bằng `main` `d11b2ed` và serving bundle mới. Chưa xác minh đăng nhập thật; Custom Access Token Hook và `app_metadata.role=admin` cho `admin@gmail.com` vẫn chờ cấu hình Supabase. Các khóa từng được chia sẻ qua chat cần được xoay.

1. Xoay Supabase secret key và Render API key đã lộ; cập nhật secret key mới vào Render backend/chatbot cần thiết, rồi thu hồi khóa cũ.
2. Chạy SQL và bật Custom Access Token Hook trong Supabase để ký claim `email_verified`.
3. Cấp `app_metadata.role=admin` cho tài khoản đã xác minh `admin@gmail.com` bằng Supabase Admin API; kiểm tra role sau khi đăng nhập lại.
4. Đăng nhập lại trên `www.plantcare.io.vn` và kiểm tra `/auth/me`, refresh token, quyền User/Admin, chatbot.
5. Chạy smoke chỉ với tài khoản test riêng; không xóa dữ liệu production hoặc các bảng OTP/session legacy.

- 22/11: đã đối chiếu luồng chat và ảnh trong mã, soạn [đề xuất nâng cấp chờ duyệt](../03-kien-truc/de-xuat-nang-cap-ai.md). Cần tái hiện lỗi ảnh trên Vercel; chưa đổi mã, API hay schema.
- 22/11: bổ sung luồng gửi ảnh, sàng lọc và hỏi tiếp ngay trong chatbot vào đề xuất chờ duyệt. Chưa triển khai.

- 22/11: triển khai chat theo tài khoản, gửi ảnh và hỏi tiếp, kế hoạch chăm sóc theo ngày và OTP email Resend. Đã kiểm tra build và luồng backend bằng PostgreSQL/nhà cung cấp giả lập. Còn cần chạy migration 0012 trên staging, thử gửi mail thật, đo chất lượng tiếng Việt và kiểm tra ảnh hai tài khoản trên Vercel. Bảng xếp hạng bệnh chờ bộ ảnh đánh giá. README đã có link demo ở commit local 8df686b; GitHub chưa nhận do lỗi kết nối. [Cấu hình và nghiệm thu](../03-kien-truc/nang-cap-chat-otp.md).

- 23/11: thêm Gmail API để gửi OTP qua HTTPS từ hộp thư riêng. Build backend và kiểm tra bằng Google/Resend giả lập đã qua. Còn cần cấp Gmail OAuth cho hộp thư gửi trên Render, deploy và thử với một email nhận khác. [Hướng dẫn](../03-kien-truc/nang-cap-chat-otp.md#otp-email-qua-gmail-api).

- 23/11: chuẩn bị chuyển sang plantcare.io.vn. Backend chỉ nhận các origin cấu hình chính xác; mẫu Render giữ cả tên miền mới và bản demo Vercel. Đã build và kiểm tra middleware cùng script bằng mạng giả lập. DNS, HTTPS, đăng nhập và OTP thật chờ tên miền được cấp. [Hướng dẫn chuyển tên miền](../../deploy/plantcare-io-vn.md).

- 23/11: nâng giao diện chat và pipeline tiếng Việt, chọn nguồn theo câu hỏi, đọc lần tưới của chủ tài khoản và giữ đúng ảnh khi hỏi tiếp. Build hai ứng dụng, cấu hình Compose và kịch bản backend với dịch vụ giả lập đã qua. Mô hình thật cần cấu hình trên Render và nghiệm thu cùng upload ảnh; bản online chưa deploy.

- 23/11: cập nhật link www.plantcare.io.vn và tài liệu pipeline đầy đủ. Chat đọc cây chủ động đính kèm, hoạt động gần đây và kết quả ảnh có cùng cây. Đăng ký và đổi email phải xác nhận OTP, giữ đăng nhập cho tài khoản cũ. Build frontend/backend và kiểm tra route với dữ liệu giả lập đã qua. Scripts smoke dùng fixture OTP local; cần chạy migration 0013, smoke với Compose và gửi OTP thật trên staging. [Pipeline, database và nghiệm thu](../03-kien-truc/pipeline-chat-va-anh.md).

- Bổ sung ca smoke cho OTP sai địa chỉ, hết hạn, dùng lại và cho luồng hỏi tiếp từ ảnh của cây đã lưu. Đã kiểm tra cú pháp script và cấu hình Compose. Docker daemon chưa khả dụng ở máy hiện tại để chạy toàn bộ smoke.

- 23/11: thêm đếm ngược gửi lại OTP khi đăng ký, đổi email và xác minh trong Hồ sơ. Sửa bước gửi mã đầu tiên khi đổi email và xóa mã vừa tạo khi dịch vụ gửi mail báo lỗi. Build frontend/backend và kiểm tra các route với DB/dịch vụ email giả lập đã qua. Cần triển khai và thử với PostgreSQL cùng hộp thư thật trên staging.

- 23/11: đã chuẩn bị cấu hình local và mở Docker Desktop. Phiên lệnh bị từ chối kết nối Docker Engine nên chưa khởi động được Compose. Vite báo sẵn sàng ở cổng 5173 nhưng lượt mở trang chưa kết nối được. Cần chạy Compose từ phiên Windows có quyền Docker rồi kiểm tra `/health/ready`.

- 23/11: tách đổi email và mật khẩu, che email trong giao diện, bổ sung xử lý lỗi gửi Gmail/Resend và log theo mã yêu cầu. Build hai ứng dụng, kiểm tra render biểu mẫu, che email và gửi OTP giả lập đã qua. Trang chủ online mở được. Bản sửa còn ở mã nguồn local, cần quyền GitHub/Render để triển khai và thử gửi OTP thật. [Kiểm tra trên Render](../03-kien-truc/nang-cap-chat-otp.md#kiểm-tra-gửi-mã-trên-render)

- 05/12: Docker Compose local đã chạy khỏe; migration `0012`–`0017` được áp dụng, `/health/ready` và frontend trả HTTP 200. Thay container cũ còn tham chiếu thư mục dự án khác; tạo lại ba file `.secrets/` local bị các thư mục rỗng che khuất và đồng bộ mật khẩu PostgreSQL hiện hữu mà không xóa volume. `node scripts/smoke-local.mjs`, `node scripts/smoke-community.mjs` và `node scripts/smoke-admin-schedules.mjs` đều đạt; cập nhật assertion smoke đăng nhập theo trường `emailVerifiedAt`. Bộ smoke xác nhận OTP bằng fixture, không gửi email thật; chưa thử hộp thư nhận, Web Push hoặc toàn bộ responsive trên Compose.
