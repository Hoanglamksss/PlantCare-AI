# Nghiệm thu lịch chăm sóc, hồ sơ và OTP

Dùng hai tài khoản thử A và B trên môi trường riêng. Các ví dụ dữ liệu dùng miền `example.test`. Khi nghiệm thu chuyển phát, cấu hình hộp thư thử nhận được thư. Dùng hướng dẫn chạy local và cấu hình ở [README](../../README.md).

| Phạm vi | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| Đăng ký | Nhập thông tin, nhận OTP, nhập từng số hoặc dán cả mã, gửi | Tự chuyển ô, xác thực rồi vào Home. Một tài khoản và một phiên đăng nhập |
| Mã không hợp lệ | Thử mã sai, mã hết hạn sau 10 phút, mã cũ sau gửi lại và mã đã dùng | Viền báo lỗi, không xác nhận. Sau 5 lần sai phải chờ mã hết hiệu lực |
| Giới hạn gửi | Gửi lại từ hai cửa sổ trong 60 giây, thử lượt thứ sáu trong một giờ | API trả 429 và Retry-After. Đồng hồ phản ánh thời gian phải đợi |
| Quên mật khẩu | Yêu cầu mã, xác nhận mật khẩu mới, thử lại bằng phiên cũ | Hộp thư nhận đúng mục đích. Mật khẩu mới đăng nhập được, phiên cũ hết hiệu lực |
| Tài khoản cũ | Đăng nhập với email chưa xác thực, mở một tab chính rồi xác thực trong Hồ sơ | Xem được Hồ sơ. Backend hạn chế các tab chính cho đến khi email được xác thực |
| Hồ sơ | Thêm cây, quét ảnh và đăng bài rồi mở lại Hồ sơ. Đổi tên, ảnh, email và mật khẩu | Ba thẻ thống kê khớp dữ liệu. Avatar mới hiện ở header. Đổi thông tin đăng nhập thu hồi phiên |
| Xóa tài khoản | Dùng riêng tài khoản thử B, thử hủy, sai mật khẩu rồi xác nhận đúng | Hủy giữ dữ liệu. Xác nhận đúng xóa dữ liệu của B, chặn phiên cũ, ảnh vào hàng đợi thu dọn. Quản trị viên cuối cùng được bảo vệ |
| Lịch | Chọn một thứ trong tuần, vuốt sang tuần sau, mở tháng. Tạo lịch tưới, đặt nhắc trước, thêm ghi chú | Dấu màu theo loại việc. Ngày và giờ theo Việt Nam. Sửa, tải lại và xóa đều phản ánh trong Home và Đặt lịch |
| Lặp và đánh dấu | Tạo lịch 31/01 theo tháng qua tháng 2 năm nhuận. Thử mỗi 2 ngày, tuần. Đánh dấu xong, mở lại, bỏ qua một lần | Ngày cuối tháng được điều chỉnh. Thao tác một ngày giữ nguyên các ngày khác. Home giảm số việc còn lại |
| Nhắc trước | Tạo việc sau 6 phút, chọn nhắc trước 5 phút, chờ worker. Lặp lại với việc đã bỏ qua, lịch tạm dừng và cây lưu trữ | Chỉ việc còn hiệu lực sinh một thông báo cho lần đó. Badge cập nhật ở chu kỳ polling 30 giây |
| Email và Web Push | Bật từng kênh trong Hồ sơ, cấp quyền trên thiết bị HTTPS, đóng tab. Đặt việc sắp đến hạn. Kiểm tra cả lúc tắt từng kênh | Email đến hộp thư đã xác thực. Push mở được Thông báo. Sau khi tắt kênh, các việc mới chỉ đến các kênh còn bật |
| Thông báo | Xem lời chào hệ thống, kết quả kiểm tra, bình luận từ B và nhắc lịch. Đọc một mục, đọc tất cả, vuốt xóa, dùng nút Xóa bằng bàn phím | Nhóm đúng ngày Việt Nam, số chưa đọc nhất quán sau tải lại. A chỉ thấy dữ liệu của A |
| Chat và Quét | Hỏi về cây đính kèm, tạo bản xem trước lịch AI, bỏ chọn một việc, đổi giờ và thêm vào Đặt lịch. Bấm thêm lại sau lỗi mạng. Xóa một cuộc trò chuyện rồi xóa toàn bộ sau xác nhận. Quét ảnh lớn qua mạng chậm | Hồ sơ cây/thời tiết cá nhân hóa gợi ý. Giờ mặc định 07:00 UTC+7. Lịch có tên cây, xuất hiện ở Đặt lịch và không trùng khi retry; thông báo đến hạn ở chuông/Push nếu đã bật. Chat history cập nhật ngay, tin nhắn cũng bị xóa và lỗi RLS được báo rõ |
| Thời tiết | Chọn cây và khu vực trong lịch. Thử khi nhà cung cấp thời tiết hoặc mô hình gián đoạn | Hiển thị nhiệt độ, mưa và nguồn gợi ý. Khi thời tiết lỗi có nút thử lại. Khi mô hình thiếu cấu hình có hướng dẫn theo quy tắc |
| Giao diện | Kiểm tra 320, 360, 390, 430, 768, 1280 px, bàn phím, giao diện tối và giảm chuyển động. Thử lỗi tải, rỗng, ngoại tuyến rồi kết nối lại. Nhấn từng loại nút | Chat chỉ cuộn một vùng tin nhắn; header cố định, composer nằm trên nav/safe-area; gợi ý cuộn ngang không chặn cuộn dọc. Nút đang nhấn nền trắng, chữ/icon tương phản. Dialog/sheet đóng bằng Escape, không tràn ngang |

## Các lệnh kiểm tra

```powershell
npm.cmd run build --prefix backend
node --test scripts/test-care-logic.mjs
npm.cmd run build --prefix frontend
docker compose config --quiet
node scripts/smoke-local.mjs
node scripts/smoke-community.mjs
node scripts/smoke-admin-schedules.mjs
```

Ba smoke script cần bộ Compose local đã sẵn sàng. Script lịch kiểm tra ngày nhuận, quyền của chủ cây, trạng thái từng lần lặp, nhập trùng và chạy worker đồng thời. Việc gửi OTP, email nhắc và Web Push đến thiết bị thật cần cấu hình dịch vụ tương ứng.
