# Mẫu biên bản kiểm thử và phản hồi CLO2

## Ảnh Bearer và tên hiển thị Cộng đồng · 07/12/2026

Frontend/backend typecheck và build đạt. `test-protected-photo.mjs` 6/6 đạt với `requestBlob` thật, Auth/fetch giả: gửi Bearer/refresh, `omit`/`no-store`, chỉ cấp object URL cho ảnh, hủy request/thu hồi URL, chặn stale response, URL lạ/traversal và phản hồi không phải ảnh. Cộng đồng truyền callback hết phiên qua bài/bình luận/lịch sử/editor; avatar/nhật ký dùng chung loader và giữ preview local. `test-community-author.mjs` 7/7 đạt: tên đã nhập được ưu tiên; tên trống dùng bí danh; response và handler modern/legacy không lộ ID/email/phone/avatar hay cột trợ giúp; query vẫn lọc chủ bị khóa/xóa và quyền đọc. Smoke-community cập nhật kỳ vọng tên theo Hồ sơ test, chỉ kiểm tra cú pháp, chưa chạy DB tích hợp. Chưa nghiệm thu ảnh thật/tài khoản production; deploy và bước tiếp ở [trạng thái](../02-phat-trien/trang-thai.md).

## Quét AI và phục hồi ảnh đã lưu · 07/12/2026

Backend typecheck/build và 3 test `test-scan-response.mjs` đạt: worker completed nhưng thiếu AI phải trả `aiStatus: missing`, không tự tạo lời khuyên mẫu; AI đã lưu có trạng thái riêng; quyền retry sàng lọc giữ nguyên. Frontend typecheck/build và 7 test `test-scan-analysis.mjs` đạt: phân tích lại ảnh cũ giữ ID, đọc ảnh riêng/tải cây thiếu, lỗi model không lưu, chỉ thành công sau lưu, poll cũ không xóa AI và abort không bắt đầu bước tiếp. Bot có 7 test scan mới và 5 test chat cũ đạt, gồm schema/image payload, fallback cho JSON hỏng/truncated/shape, empty response lỗi, phản hồi bị chặn và cây không có quyền. Probe model thật dùng JPEG hình học giả lập, không dữ liệu người dùng, trả HTTP 200 JSON đúng shape/mức chắc chắn thấp sau lần gọi đầu 503. Chưa kiểm tra chất lượng phân tích ảnh thật hay luồng tài khoản production; deploy và phần còn mở ở [trạng thái](../02-phat-trien/trang-thai.md).

## Đồng bộ cây theo Supabase UID · 07/12/2026

Lỗi người dùng báo `42501` được đối chiếu với code và policy `plants`: frontend gửi ID PlantCare vào `user_id` thay vì UUID Auth. Sửa helper và cả bốn điểm gọi trong Chat/Quét; lấy UID bằng `auth.getUser()`, dừng ghi khi lỗi hoặc thiếu người dùng. `node --test scripts/test-plant-sync.mjs` đạt 4/4 bằng dữ liệu giả: ID PostgreSQL khác ID Auth, helper lịch dùng đúng UID, retry cùng khóa, phiên lỗi/vắng mặt không ghi DB. Frontend typecheck và Vite build native đạt, bundle `index-cHtgeByS.js`; `git diff --check` đạt. Không đổi RLS/schema hay ghi dữ liệu production; kết quả deploy và phần cần thử thật ở [trạng thái](../02-phat-trien/trang-thai.md).

## Rà soát và triển khai · 07/12/2026

- Backend `ad27ae5`, chatbot `249639a` đã tự deploy từ `main` và đạt `live` trên Render; deploy ID và phần còn mở ở [trạng thái bàn giao](../02-phat-trien/trang-thai.md). Frontend production phục vụ `index-WSH_x9iZ.js`, trùng bản build local.
- Backend typecheck/build, frontend typecheck/build (Vite `--configLoader native` do sandbox chặn bundle config), `git diff --check`, 5/5 `scripts/test-care-logic.mjs` và 5/5 `plant-bot/test-regressions.mjs` đạt. Bot tests dùng DB/model/fetch giả, không đọc `.env` hoặc gọi mạng thật; kiểm tra lỗi lưu user/assistant không phát `done` và hai parser chấp nhận SSE comment.
- Sau deploy: website, bot `/`, backend `/health/live` và `/health/ready` trả 200; `node scripts/check-domain.mjs https://www.plantcare.io.vn` đạt 401 cho guest và 403 cho Origin lạ. Log backend có `Database migrations are up to date.` và `embedded_python_ready`; lần deploy trước đã ghi áp dụng `0020`.
- Supabase CLI chỉ truy vấn metadata với `--read-only`: cột/index đồng bộ cây, UUID nullable của conversation, RLS/policy owner và mặc định `auth.uid()` đúng yêu cầu code. Không chạy migration, đọc nội dung người dùng hay ghi dữ liệu test production. Chưa nghiệm thu đăng nhập/AI/lịch/xóa chat giữa hai tài khoản staging, Push hoặc responsive với bàn phím mở.

## Bản 0.5 · local ngày 19/11/2026

Môi trường: Docker Compose local, Node.js/React/PostgreSQL/MinIO/Python, migration `0001`–`0011`. Tài khoản thử giả; chưa ghim mã commit trong biên bản này. Kết quả dưới được tổng hợp từ các agent chạy lệnh ở phiên triển khai, không đại diện cho môi trường VPS/R2.

| Phạm vi | Kết quả | Bằng chứng/lệnh |
| --- | --- | --- |
| Frontend/backend TypeScript, build Docker | Đạt theo root | `npm run typecheck` từng package và lượt dựng Compose 0.5 |
| Hồi quy nền tảng, hồ sơ, nhật ký/ảnh, chia sẻ và chatbot | Đạt theo root | `node scripts/smoke-local.mjs` |
| Bài đăng nhiều ảnh, giữ/bỏ ảnh khi sửa, phân trang, cảm xúc, bình luận ảnh/trả lời/thích | Đạt, script thoát 0 theo backend agent | `node scripts/smoke-community.mjs` |
| Cây/ảnh sai chủ, CSRF, parent khác bài, consent lịch sử, thu hồi quyền tổng, xóa cascade | Đạt trong bộ cộng đồng theo backend agent | Cùng script community; xác minh bằng HTTP và ảnh thực qua kho local |
| API Admin, cấp quyền CLI, khóa/mở và thu hồi phiên, kiểm duyệt không tự mất sau sửa | Đạt, script thoát 0 theo platform agent | `node scripts/smoke-admin-schedules.mjs` |
| Lịch CRUD/ownership, replay clientId và deleted 410, hai worker không nhân đôi, thông báo riêng/read-all, tháng nhuận/cuối tháng | Đạt trong bộ Admin/lịch theo platform agent | Cùng script Admin/lịch; PostgreSQL thực và kiểm tra qua phiên mới |
| Hai Admin khóa đồng thời vẫn còn Admin hoạt động | Đạt theo platform agent | Cùng script Admin/lịch; dữ liệu giả của lượt này được dọn sau chạy |
| Giao diện và Swagger 0.5 | Đạt phạm vi đã thử | Hồ sơ, tạo bài/bình luận ảnh, kiểm duyệt Admin, lưu lịch qua tải lại, nhắc/đã đọc. Swagger GET `/notifications` trả 200 bằng phiên giả. Bố cục 1280 px và cộng đồng 480 px không tràn ngang; camera hai lề bằng nhau. [Ảnh](anh-0.5/README.md) |
| Xác minh cấu hình production | Đạt bằng fixture local | Compose, Nginx không có quyền root với chứng chỉ giả, envsubst giữ biến Nginx, shell/YAML, deploy khóa đồng thời, backup nguyên tử, dừng khi migration lỗi. Chưa chạy VPS/R2 thật hoặc GitHub workflow |
| Camera vật lý, R2/Cloudflare/VPS, tải và khôi phục backup, chất lượng AI phân bệnh | Chưa chạy/nghiệm thu | Cần thiết bị, môi trường và dữ liệu đánh giá tương ứng |
| Mạng chậm/mất kết nối trên UI, nhập lịch cũ có mục lỗi | Chưa nghiệm thu bằng trình duyệt | Đã sửa xử lý hủy yêu cầu, giữ tiến độ nhập, `clientId` và polling; API chống trùng đạt. Cần kiểm tra UI bằng mô phỏng mạng và dữ liệu cũ riêng |

Các kết quả phía trên là biên bản lịch sử 0.5. Smoke scripts hiện yêu cầu Supabase test access tokens qua biến môi trường và không tạo/xóa tài khoản; chúng ghi dữ liệu kiểm thử, nên chỉ chạy trên local/staging dành riêng cho test. Không chạy script trên production. Không đưa access token, secret, mật khẩu hoặc dữ liệu khách hàng vào bằng chứng. Khi root có kết quả mới, cập nhật bảng này và [snapshot bàn giao](../02-phat-trien/trang-thai.md).

## Biên bản của nhóm

| Mục | Điền khi thực hiện |
| --- | --- |
| Người thực hiện và ngày | |
| Commit, phiên bản mô hình và môi trường | |
| Bộ dữ liệu thử hoặc phiên bản kịch bản | |
| Điều kiện môi trường đo tải nếu áp dụng | |

| ID ca kiểm thử | Kết quả mong đợi | Kết quả quan sát | Trạng thái | Bằng chứng hoặc issue |
| --- | --- | --- | --- | --- |
| | | | Chưa chạy | |

Trạng thái sử dụng gồm **Chưa chạy**, **Đạt**, **Không đạt** và **Bị chặn**. Với ca bị chặn, ghi lý do và điều kiện để chạy lại. Bằng chứng có thể là ảnh Swagger, báo cáo CI, kết quả k6, báo cáo đánh giá AI hoặc nhật ký diễn tập phục hồi đã lọc dữ liệu nhạy cảm.

## Phản hồi kiểm thử dự án nhóm khác

Chỉ kiểm thử trong môi trường và phạm vi nhóm bạn cung cấp. Dùng tài khoản, ảnh và dữ liệu thử nghiệm theo hướng dẫn của nhóm bạn.

| Mục | Điền khi thực hiện |
| --- | --- |
| Nhóm nhận phản hồi và tên ứng dụng | |
| Người kiểm thử, ngày và bản build | |
| Môi trường, thiết bị và phạm vi được phép | |
| Tiêu đề phát hiện hoặc khuyến nghị | |
| Các bước tái hiện | |
| Kết quả mong đợi và kết quả thực tế | |
| Ảnh hưởng và mức ưu tiên đề xuất | |
| Bằng chứng đã che dữ liệu nhạy cảm | |
| Đường dẫn issue hoặc kênh đã gửi | |
| Phản hồi của nhóm bạn và kết quả kiểm tra lại | |

Đính kèm biên bản đã điền và liên kết issue trong báo cáo CLO2. Nếu kiểm tra lại sau khi nhóm bạn sửa, ghi bản build mới và đối chiếu cùng các bước tái hiện.
