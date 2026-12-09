# Kiểm tra responsive · 10/12/2026

Ảnh và `results.json` được tạo bằng Chromium headless, dữ liệu tài khoản/cây/lịch hoàn toàn giả. Tất cả yêu cầu API/Auth/Supabase/chatbot được chặn và trả fixture trong trình duyệt; không đăng nhập, ghi dữ liệu hay tải nội dung tài khoản production.

Kết quả: **92/92 kiểm tra responsive/tương tác đạt, không có lỗi JavaScript**, frontend typecheck/build đạt và 25 kiểm thử hồi quy ảnh riêng tư/đồng bộ/lịch/Quét đạt. [Vercel production](https://vercel.com/mpdev/plant-care-ai/HnT9VbDuUaK6nBU4GYp4TC7fd5G1) của commit `8149685` success; trang, JS và CSS trả HTTP 200, SHA-256 hai bundle online trùng build local. [Bằng chứng triển khai](deployment.json).

`scripts/check-responsive.mjs` mở preview local, kiểm tra 12 màn/trạng thái ở 320, 390, 768, 1024, 1280, 1440 và 1920 px: welcome, login, register, dashboard, danh sách cây, chi tiết cây, lịch, tạo công việc, Quét, AI, Cộng đồng và Hồ sơ. Kiểm tra tràn ngang, lỗi JavaScript, tìm cây từ header, mở biểu mẫu thêm cây, hoàn thành công việc, vị trí composer chat trên menu ở ba kích thước mobile/tablet và viewport 390×480 mô phỏng vùng hiển thị thu hẹp. Không thay thế nghiệm thu bàn phím trên điện thoại thật hoặc các luồng đăng nhập/AI/upload thực.

Chạy lại từ thư mục gốc (cần Chromium đã cài cho Playwright; có thể dùng `PLAYWRIGHT_CHROMIUM_EXECUTABLE` trỏ tới bản Chromium local):

```powershell
npm.cmd ci --prefix frontend
npm.cmd run build --prefix frontend -- --configLoader native
npm.cmd run preview --prefix frontend -- --host 127.0.0.1 --port 5174 --configLoader native
# Trong terminal khác, tại thư mục gốc:
node scripts/check-responsive.mjs
```

Mặc định lưu kết quả trong `frontend/node_modules/.cache/ui-report`; đặt `PLANTCARE_UI_OUTPUT` để chọn thư mục khác. Script chỉ cho phép URL localhost/127.0.0.1; `PLANTCARE_UI_BASE` chọn cổng preview khác. Đã dùng Chromium local build 1248 cho lượt kiểm tra này.

| PC | Điện thoại |
| --- | --- |
| [Dashboard 1440 px](member-home-1440.png) | [Vườn cây 390 px](member-garden-390.png) |
| [Lịch 1440 px](member-schedule-1440.png) | [Lịch 390 px](member-schedule-390.png) |
| [AI 1440 px](member-chat-1440.png) | [AI 390 px](member-chat-390.png) |
| [Welcome 1440 px](guest-home-1440.png) | [Welcome 390 px](guest-home-390.png) |
| [Đăng nhập 1440 px](guest-login-1440.png) | [Đăng nhập 390 px](guest-login-390.png) |
