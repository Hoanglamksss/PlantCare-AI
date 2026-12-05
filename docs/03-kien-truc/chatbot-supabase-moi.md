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

- `conversations` và `messages` được đọc trực tiếp qua Supabase SDK, theo RLS. Lịch sử hiển thị tối đa 50 cuộc trò chuyện; tin nhắn trong mỗi cuộc sắp tăng dần theo `created_at`.
- Nguồn trích dẫn có trong sự kiện streaming hiện tại. Hợp đồng bảng `messages` không có cột nguồn, vì vậy nguồn không xuất hiện lại khi mở lịch sử cũ.
- Garden hiện tại tiếp tục là nguồn dữ liệu cây PostgreSQL. Khi người dùng bấm **Tạo lịch** trên một cây, frontend đồng bộ cây đó sang bảng Supabase `plants` bằng cùng UUID, rồi gọi `POST /api/schedule`. Trường ánh xạ: `nickname → name`, `speciesName → species`, `plantedOn → planted_at`, `note → notes`, `location → null`.
- Cây không bị xóa khỏi Garden và không có migration. Bảng/policy Supabase phải cho phép RLS owner tạo/cập nhật bản ghi với các trường hợp đồng đã nêu và UUID được giữ nguyên. Nếu schema thực tế yêu cầu trường khác hoặc từ chối upsert theo ID, thao tác sẽ báo lỗi; cần thống nhất schema ngoài trước khi thay đổi ứng dụng.
- Nhắc việc được tải từ Supabase `reminders`; thao tác hoàn tất cập nhật `done`. Thông báo trình duyệt dùng giờ địa phương 09:00 của `due_date`, chỉ chạy khi trang đang mở và người dùng đã cấp quyền. Trình duyệt web không bảo đảm thông báo khi ứng dụng đã đóng; cần dịch vụ push/background nếu yêu cầu nhắc nền.

## Ảnh, vị trí và lỗi

Ảnh JPEG/PNG/WebP có giới hạn gốc 3,7 MB, được thu nhỏ cạnh dài tối đa 1024 px và mã hóa JPEG quality 0.8 trước khi chuyển base64. Luồng chat dùng `fetch` + `ReadableStream`, gom buffer theo sự kiện `data:` và hỗ trợ dừng bằng `AbortController`. Timeout là 120 giây; sau 10 giây hiện thông báo máy chủ có thể đang khởi động.

Vị trí chỉ được xin khi người dùng bật tùy chọn. Nếu bị từ chối, request tiếp tục không có `lat`/`lon`. Các lỗi 400/401/429/503, lỗi mạng và lỗi giữa luồng đều có thông báo tiếng Việt; lỗi có thể thử lại hiển thị nút thử lại.

## Kiểm tra

Đã xác nhận `npm run build` (typecheck và Vite production build) cùng `git diff --check`. Chưa có URL backend thật, Supabase URL/key thật hoặc schema/policy Supabase để chạy end-to-end.

| Luồng | Trạng thái |
| --- | --- |
| Build/typecheck frontend | Đã chạy, đạt |
| Gửi tin nhắn và thấy chữ chạy dần | Chưa xác minh với backend thật |
| Hỏi tiếp cùng `conversationId`, tải lại lịch sử | Chưa xác minh với Supabase/backend thật |
| Gửi ảnh, kiểm tra nguồn, gửi 👍/👎 | Chưa xác minh với dịch vụ thật |
| Đồng bộ cây, tạo lịch, đọc và hoàn tất nhắc việc | Chưa xác minh với schema/RLS thật |
| Mất mạng, token hết hạn, 429/503 và thử lại | Chưa xác minh end-to-end |
| Thông báo trình duyệt | Chưa chạy trên thiết bị thật; chỉ hỗ trợ best-effort khi trang đang mở |
