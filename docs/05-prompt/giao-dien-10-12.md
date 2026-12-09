# Giao diện responsive theo tham chiếu 10/12/2026

Người dùng yêu cầu chỉnh web cho điện thoại và PC theo hai ảnh chín màn hình/desktop đã cung cấp, hạn chế backend, sau đó deploy. Ảnh là tham chiếu thị giác; tên, lịch và số liệu trong ảnh không phải dữ liệu tài khoản.

- Dùng DM Sans cho tiêu đề/nội dung, nền kem xanh `#eef3e9`, chữ `#193522`, xanh chính `#306d42`, sidebar xanh đậm, thẻ trắng và pastel bo tròn. Giữ thương hiệu PlantCare AI của dự án.
- PC trên 896 px có sidebar: Tổng quan, Cây của tôi, Lịch chăm sóc, Quét nhận diện, Chuyên gia AI, Cộng đồng, Cài đặt. Dashboard chia nội dung chính và cột lịch/công việc/AI; tablet gộp thành một cột.
- Điện thoại có năm tab Tổng quan, Cây của tôi, Quét, Lịch, Cộng đồng. AI và Hồ sơ mở từ header. Màn chào/đăng nhập dùng lá SVG tự vẽ theo ảnh; đăng ký mở được từ `#login?mode=register`.
- Dashboard giữ dữ liệu thật: số cây đã tải (có `+` khi còn trang sau), việc tưới hôm nay, việc đang chờ trong bảy ngày và trạng thái lần kiểm tra mới nhất. Biểu đồ hồng biểu diễn số việc đã lưu đang chờ theo ngày. Không hiển thị độ ẩm, lượng nước, nhiệt độ lý tưởng hoặc tỷ lệ khỏe giả khi chưa có dữ liệu tương ứng.
- Tìm cây từ header chuyển tới bộ lọc tên/loài trong Vườn cây; chỉ tìm trong các trang đã tải, vẫn có tải thêm. Ảnh mặc định là SVG minh họa năm loài hiện được hỗ trợ; ảnh nhật ký/cộng đồng vẫn tải theo quyền cũ.
- Chat điện thoại dành một vùng cuộn tin nhắn; header và menu thật tham gia tính chiều cao, giữ ô nhập/vị trí/chú thích phía trên menu. Biểu mẫu lịch giữ đủ điều khiển hiện có.

Không đổi backend, API, schema, quyền truy cập hoặc biến môi trường triển khai. Frontend deploy vào Vercel hiện có qua `main`; commit dùng `[skip render]` để tránh build lại backend không đổi theo cấu hình đang có.

[Bằng chứng responsive](../06-kiem-thu/anh-responsive-10-12/README.md) · [Quyết định D36](../02-phat-trien/quyet-dinh.md)
