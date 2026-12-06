# Chatbot dùng Supabase và backend ngoài

> Cập nhật 06/12/2026: kiến trúc hai phiên đăng nhập trong bản lịch sử bên dưới đã được thay bằng một Supabase Auth dùng chung toàn app/chatbot. Không dùng các chỉ dẫn “Hai phiên đăng nhập”; PlantCare backend hiện xác minh cùng Bearer JWT. Xem [quyết định auth](../02-phat-trien/quyet-dinh.md) và [hợp đồng API](api.md).

## Phạm vi

Frontend React/Vite gọi dịch vụ chatbot bên ngoài tại `VITE_CHAT_API_BASE_URL`. Chat AI vẫn nằm trong điều hướng chung; phần màn hình cũ gọi `/api/v1/chat` đã được thay bằng giao diện streaming mới. Backend PlantCare dùng cùng Supabase Auth cho mọi route có bảo vệ.

## Cấu hình frontend

Tạo `frontend/.env.local` từ `frontend/.env.example`, sau đó thay ba giá trị mẫu bằng URL backend Render, Supabase URL và Supabase publishable key thật. Chỉ publishable key được phép ở frontend; không dùng Gemini key, Supabase secret hoặc `service_role`.

```powershell
Copy-Item frontend\.env.example frontend\.env.local
Set-Location frontend
npm install
npm run dev
```

`VITE_CHAT_API_BASE_URL` là origin backend không có dấu `/` cuối. Backend ngoài phải cho phép CORS từ domain frontend đang chạy. Cấu hình CORS của dịch vụ ngoài không được thay đổi từ repository này.

## Một phiên đăng nhập

Frontend dùng chung một Supabase client cho toàn app. Đăng ký/đăng nhập/đăng xuất/khôi phục mật khẩu và trạng thái phiên do Supabase Auth quản lý. Mỗi request PlantCare lấy access token mới qua `supabase.auth.getSession()` ngay trước khi gửi; chatbot ngoài dùng cùng Supabase session. Backend PlantCare xác minh JWT bằng JWKS, issuer, audience và expiry.

Tính năng chính yêu cầu claim `email_verified` đã ký trong JWT; cấu hình Custom Access Token Hook nếu project chưa phát claim đó. Admin được xác định chỉ bởi `app_metadata.role`, không bởi user metadata.

## Dữ liệu và đồng bộ cây

- `conversations` và `messages` được đọc trực tiếp qua Supabase SDK, theo RLS. Lịch sử hiển thị tối đa 50 cuộc trò chuyện; tin nhắn trong mỗi cuộc sắp xếp tăng dần theo `created_at`. Xóa từng cuộc hoặc xóa tất cả đều xác nhận trước, xóa messages trước rồi conversations và cập nhật giao diện lạc quan. Metadata production ngày 07/12/2026 xác nhận policy `own_rows FOR ALL` đã bao gồm DELETE theo chủ; không cần chạy SQL bổ sung. Chatbot chỉ phát SSE `done` sau khi lưu thành công cả hai tin nhắn; lỗi lưu được trả qua sự kiện lỗi của stream.
- Nguồn trích dẫn có trong sự kiện streaming hiện tại. Hợp đồng bảng `messages` không có cột nguồn, vì vậy nguồn không xuất hiện lại khi mở lịch sử cũ.
- Garden PostgreSQL là nguồn dữ liệu cây. Khi mở Chat AI với cây đã chọn, đổi cây, gửi tin nhắn theo cây, tạo lịch xem trước hoặc Quét theo cây, frontend đồng bộ hồ sơ qua Supabase theo `(user_id, external_id)`. `user_id` lấy từ `client.auth.getUser()` của phiên Supabase hiện tại; không lấy `session.user.id` của PlantCare vì đó là `accounts.id` trong PostgreSQL, khác UUID Auth. Nếu thiếu hoặc lỗi phiên thì dừng trước khi ghi. Trường ánh xạ: `nickname → name`, `speciesName → species`, `location → location`, `plantedOn → planted_at`, `note → notes`. `external_id` giữ UUID PlantCare.
- Trường vị trí trồng là tùy chọn, dạng văn bản ngắn (ví dụ ban công/cửa sổ), không yêu cầu địa chỉ nhà. Migration PostgreSQL `0020` thêm `user_plants.vi_tri` và trường kết quả AI, đã được Render áp dụng; readiness kiểm tra cả hai cột. Metadata Supabase ngày 07/12/2026 xác nhận `plants.external_id` cùng unique index `(user_id, external_id)` đã có. Không chạy lại SQL trong lượt rà soát này.
- RLS phải cho phép người dùng chỉ upsert cây của chính mình. `POST /api/chat` gửi `plantId` mỗi lượt; backend tìm cây theo `user_id` và `external_id`, rồi chỉ đưa hồ sơ được chọn vào system prompt. `POST /api/schedule` chỉ tạo bản xem trước, không lưu. Người dùng chọn từng việc/giờ (mặc định 07:00, UTC+7); frontend lưu vào lịch PostgreSQL qua `/api/v1/schedules` với `clientId`, nhờ vậy retry không tạo bản ghi trùng.
- Worker PostgreSQL tạo thông báo in-app theo giờ lịch; chuông cập nhật định kỳ và inbox giữ lịch sử. Kênh Push/Web Push đã có service worker, lưu thiết bị và hàng đợi chuyển phát trong migration `0017`; chỉ gửi khi người dùng bật Push, backend có cấu hình VAPID và thiết bị đã đăng ký.

## Ảnh, vị trí và lỗi

Chat nén ảnh có giới hạn gốc 3,7 MB; Quét nhận ảnh gốc tối đa 8 MiB rồi thu nhỏ cạnh dài tối đa 1024 px, mã hóa JPEG quality 0.8 và gửi đến `/api/scan`. Endpoint trả JSON có cấu trúc; lỗi model hoặc phản hồi không hợp lệ được báo rõ, không rơi về lời khuyên mẫu. Kết quả được lưu cùng lần quét. Ảnh lịch sử tải bằng request có Bearer token rồi tạo object URL. Luồng chat dùng `fetch` + `ReadableStream`, mở SSE trước khi nạp ngữ cảnh, timeout 120 giây và chỉ báo ba chấm khi đang chờ.

Từ sửa lỗi ngày 07/12/2026, `status`/`modelVersion` của `/diagnoses` vẫn mô tả worker sàng lọc cũ; `completed` ở đó không xác nhận AI đã chạy. API luôn trả `aiStatus` (`completed` hoặc `missing`) và `aiAnalysis` (JSON hoặc `null`), ngừng trả lời khuyên mẫu `recommendation`/`possibleCauses`/`careSteps` suy từ màu lá. UI Quét và nhật ký dùng kết quả AI, hiển thị chờ/lỗi AI riêng và chỉ báo thành công sau khi lưu. Ảnh lịch sử chưa có AI có thể tải lại qua Bearer và phân tích/lưu trên cùng diagnosis ID, không tạo lần quét mới. Poll/refresh cũ không được làm mất AI vừa lưu. Mỗi lượt có timeout 120 giây và hủy khi rời màn hình.

Bot Quét dùng `responseJsonSchema`, tối đa hai lần gọi model (kể cả lỗi JSON/cấu trúc hoặc output bị cắt), 40 giây mỗi request và 90 giây tổng. Phản hồi bị chặn không được chuyển sang model khác để vượt chặn. Log chỉ mã lỗi/status/request ID. Một probe bằng JPEG hình học giả lập đã trả HTTP 200 với JSON hợp lệ và mức chắc chắn thấp sau khi model đầu trả 503; không dùng ảnh hay tài khoản người dùng cho probe này.

Bot ghi log thời gian không chứa nội dung người dùng cho xác thực, đọc cây/lịch sử, thời tiết, embedding, model, chữ đầu tiên và tổng thời gian. Thời tiết được cache trong bộ nhớ theo tọa độ làm tròn trong 12 phút; RAG bỏ qua câu chào và câu ngắn dưới bốn từ. Gọi trang gốc bot nền khi mở ứng dụng để giảm độ trễ do cold start. Chưa có số baseline production trước khi bật log; cần so sánh log Render sau khi triển khai.

Vị trí chỉ được xin khi người dùng bật tùy chọn. Nếu bị từ chối, request tiếp tục không có `lat`/`lon`. Các lỗi 400/401/429/503, lỗi mạng và lỗi giữa luồng đều có thông báo tiếng Việt; lỗi có thể thử lại hiển thị nút thử lại.

## Kiểm tra

Ngày 07/12/2026: frontend typecheck và Vite production build đạt (dùng `--configLoader native` khi sandbox chặn bước bundle config), backend typecheck/build, 5/5 care tests, 5/5 bot regression tests và `git diff --check` đạt. Production trả HTTP 200, bundle frontend trùng local; schema/RLS Supabase được kiểm tra chỉ đọc. Các luồng có tài khoản và model thật dưới đây vẫn cần nghiệm thu staging.

| Luồng | Trạng thái |
| --- | --- |
| Build/typecheck frontend | Đã chạy, đạt |
| Gửi tin nhắn và thấy chữ chạy dần | Chưa xác minh với backend thật |
| Hỏi tiếp cùng `conversationId`, tải lại lịch sử | Chưa xác minh với Supabase/backend thật |
| Gửi ảnh, kiểm tra nguồn, gửi 👍/👎 | Chưa xác minh với dịch vụ thật |
| Đồng bộ cây, tạo lịch, đọc và hoàn tất nhắc việc | Chưa xác minh với schema/RLS thật |
| Mất mạng, token hết hạn, 429/503 và thử lại | Chưa xác minh end-to-end |
| Thông báo trình duyệt | Chưa chạy trên thiết bị thật; chỉ hỗ trợ best-effort khi trang đang mở |
