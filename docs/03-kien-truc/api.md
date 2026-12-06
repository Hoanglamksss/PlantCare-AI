# Hợp đồng API PlantCare AI · Supabase Auth

React/Vite gọi Node.js backend theo các đường dẫn `/api/v1`; JSON dùng camelCase, thời gian trả về theo ISO 8601 UTC. [OpenAPI](../../backend/src/openapi.ts) và router trong mã nguồn là hợp đồng thực thi. Migration `0020_plant_location_and_ai_analysis.sql` đã được Render áp dụng, thêm vị trí cây và JSON kết quả AI. Từ bản `ad27ae5`, `GET /health/ready` chỉ trả 200 khi schema có cả `user_plants.vi_tri` và `diagnoses.ket_qua_ai` cùng các bảng/cột đã kiểm tra trước đó; schema thiếu trả 503 theo hợp đồng health hiện có.

## API của dịch vụ plant-bot

Các route sau dùng Bearer token Supabase tại `VITE_CHAT_API_BASE_URL`. Supabase lọc dữ liệu theo quyền của tài khoản gửi yêu cầu.

| Route | Hợp đồng |
| --- | --- |
| `POST /api/chat` | `plantId` là UUID tùy chọn cho lượt hỏi hiện tại; backend nạp hồ sơ cây được chọn và đưa vào chỉ dẫn hệ thống. Khi tạo hội thoại, server lưu khóa cây Supabase hoặc `null`. Phản hồi dùng SSE và mở luồng trước khi nạp ngữ cảnh. UUID sai trả `400`; cây không có quyền truy cập trả lỗi SSE rõ ràng. |
| `POST /api/scan` | Nhận ảnh JPEG đã nén, `speciesCode` và `plantId` tùy chọn; trả JSON gồm bệnh nghi ngờ, mức chắc chắn (`cao`, `trung bình`, `thấp`), triệu chứng quan sát, cách xử lý và thời điểm cần hỏi cán bộ khuyến nông. Dùng JSON schema, tối đa hai lần gọi kể cả lỗi JSON/kết quả bị cắt, ưu tiên model dự phòng ở lần hai; timeout 40 giây mỗi request và 90 giây tổng. Nếu vẫn lỗi thì trả 503, không dùng kết quả mẫu. |
| `POST /api/schedule` | Nhận `plantId` PlantCare và vị trí tùy chọn; tìm hồ sơ theo `user_id` + `external_id`, tạo bản xem trước AI theo tên/loài/vị trí/ngày trồng/ghi chú và thời tiết. Trả `items` gồm `title`, `activity`, `date`, `note`; không ghi dữ liệu. Người dùng chọn việc/giờ rồi frontend mới lưu qua `POST /api/v1/schedules` với `clientId` chống trùng. |

## Phiên và quyền

- Supabase Auth quản lý đăng ký, đăng nhập, đăng xuất, đặt lại mật khẩu, phiên và refresh token. Frontend gửi `Authorization: Bearer <access_token>`; backend xác minh chữ ký qua Supabase JWKS, `iss`, `aud=authenticated` và `exp` trên từng request. API không nhận token cookie cũ.
- Backend tạo/liên kết hồ sơ PostgreSQL lần đầu khi xác minh JWT. Tài khoản cũ chỉ được liên kết theo đúng email khi claim email đã xác thực; `accounts.id` nội bộ và khóa ngoại hiện có được giữ. `accounts.supabase_user_id` lưu UUID Supabase.
- `GET /auth/me` trả `user.id = accounts.id` của PlantCare. Khi ghi trực tiếp bảng Supabase, frontend phải lấy UUID Auth từ phiên Supabase (đồng bộ cây dùng `auth.getUser().data.user.id`) để khớp `auth.uid()` trong RLS; không dùng ID PlantCare cho `plants.user_id`.
- Vai trò Admin chỉ lấy từ `app_metadata.role` trong JWT đã xác minh; `user_metadata` chỉ được dùng cho thông tin hồ sơ. Route Admin kiểm tra quyền ở backend. Cấp vai trò trong Supabase Admin API, không qua form frontend.
- Tính năng chính yêu cầu claim `email_verified` đã ký trong access token. Cấu hình Supabase Custom Access Token Hook để bổ sung claim này nếu dự án chưa phát hành nó; nếu thiếu, tài khoản vẫn có thể mở `/auth/me` và hồ sơ nhưng bị chặn ở chức năng cần xác thực.
- API kiểm tra `Origin` chính xác cho mọi thao tác ghi từ trình duyệt. Cấu hình `APP_ORIGIN` và `APP_ADDITIONAL_ORIGINS` bằng các origin HTTPS cần dùng; không còn cookie/CSRF phiên riêng.
- Thiếu phiên trả `401`. Gọi API Admin bằng tài khoản User trả `403`. Tài nguyên riêng sai chủ trả `404` giống trường hợp ID không tồn tại. Admin có quyền quản trị danh mục và xem số liệu tổng hợp. API áp dụng cùng quy tắc chủ sở hữu cho tài nguyên riêng.
- Xóa lịch sử chat dùng Supabase SDK theo RLS, xóa tin nhắn trước rồi mới xóa hội thoại; xác nhận số dòng bị xóa để không báo thành công giả. Cần áp dụng riêng các DELETE policy giới hạn theo `auth.uid()` trong [SQL Supabase](../04-du-lieu/supabase-chat-history-delete.sql); file chỉ được soạn, chưa chạy.

## Điểm cuối

Trong kết quả Quét, `status`, `outcome`, `modelVersion` và `findings` mô tả bước sàng lọc màu lá cũ. `aiStatus: completed` chỉ xuất hiện khi `aiAnalysis` đã lưu; `missing` cần gọi AI và lưu qua `/ai-analysis`, kể cả khi `status` đã là `completed`. API không còn trả `recommendation`, `possibleCauses`, `careSteps` mẫu từ sàng lọc. Thử lại AI đọc ảnh riêng trên cùng diagnosis ID và không tạo bản ghi mới.

| Phương thức và đường dẫn | Quyền | Phản hồi dự kiến |
| --- | --- | --- |
| Supabase Auth SDK: `signUp`, `signInWithPassword`, `signOut`, `resetPasswordForEmail` | Công khai | Supabase quản lý luồng xác thực và phiên |
| `GET /auth/me` | Bearer access token hợp lệ | `200` thông tin tài khoản đã JIT provision; không có/không hợp lệ trả `401` |
| `GET /profile` · `PATCH /profile` | Chính chủ | `200` trả hồ sơ, cập nhật `displayName` và `phone`. Giá trị `null` xóa trường tùy chọn |
| `GET /profile/avatar` · `PUT /profile/avatar` · `DELETE /profile/avatar` | Chính chủ | Đọc JPEG qua đường dẫn phiên bản của hồ sơ, tải/thay ảnh qua trường multipart `image`, xóa ảnh trả `204` |
| `GET /catalog/species` | Có phiên | `200` danh sách loài đang bật để theo dõi. Khi bổ sung chẩn đoán, luồng nhận ảnh kiểm tra riêng danh sách loài có trong cấu hình mô hình |
| `GET /plants` · `POST /plants` | Có phiên | `200` danh sách của mình, `201` tạo cây từ `speciesCode`, `nickname`, `plantedOn`, `note` và vị trí trồng tùy chọn (`location`, tối đa 120 ký tự) |
| `GET /plants/{plantId}` · `PATCH /plants/{plantId}` | Chủ sở hữu | `200` xem, đổi tên, cập nhật ghi chú/vị trí/ngày trồng hoặc đặt `archived` để ngừng theo dõi. Loài cố định từ lúc tạo |
| `GET /plants/{plantId}/care-logs` · `POST /plants/{plantId}/care-logs` | Chủ sở hữu | `200` danh sách, `201` thêm mốc gồm `activity`, `note`, `happenedAt` |
| `POST /plants/{plantId}/notes` | Chủ sở hữu | `201` thêm ghi chú có `happenedAt` và nội dung chữ hoặc ảnh. Gửi JSON cho chữ hoặc multipart lặp trường `images` tối đa bốn lần, tổng tối đa 8 MiB. Trường `image` cho một ảnh vẫn dùng được |
| `PATCH /plants/{plantId}/notes/{logId}` | Chủ sở hữu | `200` sửa `happenedAt` cho ghi chú, giữ ảnh đã gắn |
| `GET /plants/{plantId}/care-logs/{logId}/photos/{photoId}` · `GET /plants/{plantId}/care-logs/{logId}/photo` | Chủ sở hữu | `200` đọc JPEG theo ID hoặc ảnh đầu tiên, `404` nếu sai chủ hoặc ảnh vắng mặt |
| `GET /diagnoses` · `POST /diagnoses` | Có phiên | `200` lịch sử, lọc theo `plantId` nếu có; `202` nhận ảnh và xếp công việc nền |
| `GET /diagnoses/{diagnosisId}` · `GET /diagnoses/{diagnosisId}/photo` | Chủ sở hữu | `200` trạng thái/kết quả với `aiStatus: completed hoặc missing`, `aiAnalysis: object hoặc null`, hoặc ảnh riêng tư với `Cache-Control: private, no-store` |
| `POST /diagnoses/{diagnosisId}/ai-analysis` | Chủ sở hữu | `200` lưu JSON phân tích AI đã kiểm tra cấu trúc vào lần quét; không thay thế bằng kết quả mẫu khi dịch vụ AI lỗi |
| `POST /diagnoses/{diagnosisId}/retry` | Chủ sở hữu | `202` xếp lại chẩn đoán `failed` đủ điều kiện, trả cùng ID và `Location` |
| `DELETE /diagnoses/{diagnosisId}` | Chủ sở hữu | `204` sau khi bỏ quyền đọc ảnh/kết quả và ghi nhận công việc xóa ảnh bền vững |
| `GET /plants/{plantId}/share` · `PUT /plants/{plantId}/share` | Chủ sở hữu | `200` đọc hoặc đổi trạng thái chia sẻ cho cây đang theo dõi hoặc đã lưu trữ. Bài dùng `title` và `caption` do chủ cây chọn. Bật `includeHistory` để chia sẻ cả lịch sử và ảnh |
| `GET /community/plants` | Có phiên | `200` danh sách cây được chia sẻ, kèm tên hiển thị của người đăng (trống thì bí danh), loại cây và số bình luận |
| `GET /community/plants/{plantId}` | Có phiên | `200` chi tiết bài chia sẻ và trạng thái chia sẻ lịch sử |
| `GET /community/plants/{plantId}/notes` · `GET /community/plants/{plantId}/diagnoses` | Có phiên | `200` các trang nhật ký và lần kiểm tra khi chủ cây bật chia sẻ lịch sử. Ảnh dùng đường dẫn dưới bài cộng đồng và trả `404` khi mất quyền đọc |
| `GET /community/plants/{plantId}/comments` · `POST /community/plants/{plantId}/comments` | Có phiên | `200` danh sách hoặc `201` bình luận về cây được chia sẻ. Nội dung gửi trong `body` |
| `DELETE /community/plants/{plantId}/comments/{commentId}` | Tác giả bình luận hoặc chủ cây | `204` xóa bình luận |
| `GET /community/posts` · `POST /community/posts` | Có phiên | `200` các trang bài đăng hoặc `201` tạo bài gắn cây của mình, ghi chú/ngày và tối đa bốn ảnh |
| `GET /community/posts/{postId}` · `PATCH /community/posts/{postId}` · `DELETE /community/posts/{postId}` | Đọc theo quyền chia sẻ; sửa/xóa chính chủ | `200` chi tiết/sửa, `204` xóa cùng bình luận và ảnh liên quan |
| `PUT /community/posts/{postId}/reaction` | Có phiên, bài đang hiển thị | Cảm xúc `heart`, `cry`, `laugh` hoặc `null`; trả số đếm thật và cảm xúc của mình |
| `GET /community/posts/{postId}/comments` · `POST /community/posts/{postId}/comments` | Đọc theo quyền bài; ghi khi bài đang hiển thị | Phân trang từng tầng bằng `parentId`, nhận chữ hoặc tối đa bốn ảnh |
| `PUT /community/posts/{postId}/comments/{commentId}/like` · `DELETE /community/posts/{postId}/comments/{commentId}` | Thích: thành viên; xóa: tác giả hoặc chủ bài | Nhận `{liked}`, hoặc xóa bình luận cùng toàn bộ nhánh trả lời |
| `GET /community/posts/{postId}/notes` · `GET /community/posts/{postId}/diagnoses` | Có phiên, cả bài và cây cho phép chia sẻ lịch sử | Lịch sử/ảnh phân trang độc lập, thu hồi ngay khi tắt chia sẻ |
| `GET /chat` | Bearer JWT hợp lệ và email đã xác minh | Tối đa 30 lượt đã lưu, trạng thái bật mô hình và `screeningEnabled` cho biết backend có cấu hình dịch vụ ảnh |
| `POST /chat` | Bearer JWT hợp lệ, email xác minh và Origin hợp lệ | Hỏi đáp chăm cây và cách dùng PlantCare, hiểu tiếng Việt không dấu, lỗi gõ và câu nối tiếp. Dùng requestId để gửi lại an toàn, diagnosisId để đính kèm ảnh và contextDiagnosisId để hỏi về một ảnh. Có thể trả lời, hỏi thêm hoặc từ chối ngoài phạm vi. Phản hồi có thể có interpretation khi cần xác nhận cách hiểu và origin để nhận biết nguồn trả lời |
| `GET /chat/screening/{id}` | Chủ sở hữu | Trạng thái, dấu hiệu và kế hoạch theo ngày |
| `GET /admin/accounts` · `PATCH /admin/accounts/{accountId}` | Bearer JWT với `app_metadata.role=admin` | Tìm tài khoản, khóa/mở đồng bộ Supabase/PostgreSQL bằng `{disabled}` |
| `GET /admin/posts` · `PATCH /admin/posts/{postId}` | Bearer JWT với `app_metadata.role=admin` | Tìm bài và ẩn/hiện bằng `{hidden}`; không xóa nội dung khi ẩn |

Danh sách lịch sử và nhật ký dùng `cursor` và `limit`, sắp xếp ổn định từ mới đến cũ. Swagger UI tại `/docs` ở local/staging, bật kiểm soát truy cập ở staging. Kiểm thử bằng Bearer token từ tài khoản Supabase User và Admin riêng. [Kịch bản Swagger](../06-kiem-thu/swagger.md) · [Chi tiết cộng đồng, ảnh và consent](cong-dong.md)

Ở bản local, `GET /plants` trả `{ items, nextCursor }`, mặc định lấy cây đang theo dõi. `archived=true` lấy cây đã lưu trữ. Danh sách cây và nhật ký nhận `limit` từ 1 đến 100 và mặc định 20. Nhật ký trả `isJournalNote`, `photoUrls` theo thứ tự tải lên và `photoUrl` cho ảnh đầu tiên. API `/notes` hỗ trợ cả cây đang theo dõi và đã lưu trữ. API ghi hoạt động `/care-logs` dùng cho cây đang theo dõi, với `activity` là `watering`, `fertilizing` hoặc `observation`.

## Nhận ảnh và trả kết quả

Bản local dùng Python `visual-screening-1` để sàng lọc vùng vàng và đốm sẫm ở cà chua, dưa leo, ớt, húng quế và bạc hà. Kết quả hoàn tất có thêm `possibleCauses` và `careSteps` theo dấu hiệu và loài đã chọn. `healthy` ở bản này có nghĩa chưa thấy hai dấu hiệu trên đủ rõ trong vùng ảnh quan sát. Hồ sơ từng cây lấy lại lịch sử bằng `GET /diagnoses?plantId=...`, gồm lần kiểm tra cũ và ảnh riêng tư. Sàng lọc và nhật ký dùng chung giới hạn tải ảnh đồng thời là một lượt mỗi tài khoản và hai lượt toàn tiến trình. Hàng đợi sàng lọc có giới hạn ba công việc chưa kết thúc mỗi tài khoản và 30 toàn hệ thống.

1. `POST /diagnoses` nhận `multipart/form-data` với `image` và `speciesCode` bắt buộc, `plantId` tùy chọn và header `Idempotency-Key`. Khi gắn cây, kiểm tra quyền sở hữu và trả `422` nếu loài đã chọn khác loài của cây. Giới hạn đề xuất là 8 MiB cho phần ảnh, tối đa 16 megapixel sau giải mã. Chấp nhận JPEG, PNG, WebP hợp lệ. Server chuẩn hóa ảnh và bỏ metadata trước khi lưu.
2. `202` trả ID, `status` và header `Location` sau khi ảnh và công việc nền đã được ghi nhận. Gửi lại cùng khóa và cùng nội dung trả `200` với ID, trạng thái hiện tại và `Location` của bản ghi đã tạo. Cùng khóa khác nội dung trả `409`. Trong 24 giờ sau khi xóa chẩn đoán, gửi lại bằng khóa cũ trả `410`. Client tạo khóa mới cho mỗi lần gửi có chủ ý.
3. Client đọc `GET /diagnoses/{diagnosisId}` sau khoảng 2 giây, tăng dần thời gian chờ và dừng khi rời trang hoặc khi trạng thái là `completed` hay `failed`. Chẩn đoán `completed` có `outcome` là `disease`, `healthy` hoặc `uncertain`, cùng điểm tin cậy và phiên bản mô hình. `speciesCode` vẫn là loài đầu vào mà User đã chọn.
4. Kết quả `completed` lưu điểm và phiên bản mô hình. `disease` trả mã bệnh, phiên bản mô hình và hướng dẫn đã duyệt nếu có. `healthy` hiển thị rằng mô hình chưa thấy dấu hiệu thuộc các bệnh được hỗ trợ. `uncertain` đưa hướng dẫn chụp lại. `failed` trả mã lỗi chung, mã theo dõi `requestId` và `retryable` để giao diện hiển thị hành động phù hợp với lỗi và trạng thái ảnh.

## Thử lại chẩn đoán bị lỗi

`POST /diagnoses/{diagnosisId}/retry` yêu cầu access token Supabase của chủ chẩn đoán và Origin hợp lệ. Chỉ nhận chẩn đoán `failed` có lỗi cho phép thử lại và bản ghi ảnh ở trạng thái sẵn sàng. API áp dụng hạn mức theo tài khoản và toàn hệ thống như khi tiếp nhận ảnh mới. Nếu phát hiện kho ảnh tạm thời gián đoạn, trả `503`.

Trong một giao dịch, API khóa job và chẩn đoán, kiểm tra lại trạng thái và sức chứa rồi đưa chẩn đoán về `queued`, xóa lỗi cũ, đặt số lần thử về 0, đặt thời điểm khả dụng về hiện tại và xóa lease cũ. ID chẩn đoán, ảnh đã lưu và job được dùng lại. Yêu cầu khác gặp trạng thái `queued`, `processing` hoặc `completed` sau khi khóa sẽ trả `409`. `202` trả ID, `status` và `Location` để client tiếp tục theo dõi. Nếu mất phản hồi, client gọi `GET /diagnoses/{diagnosisId}` để đồng bộ trước khi cho phép thao tác thử lại. Gửi lại yêu cầu tải ảnh bằng khóa cũ vẫn trả `200` với chẩn đoán hiện có.

## Lỗi và giới hạn tải

Trả lỗi JSON có `code`, `message` và `requestId`. Giá trị trả về giúp người dùng hoặc người kiểm thử xử lý lỗi mà không đưa dữ liệu riêng vào log.

| Mã | Khi dùng |
| --- | --- |
| `400`, `413`, `415`, `422` | Sai cấu trúc, ảnh quá giới hạn byte hoặc số điểm ảnh, định dạng không hỗ trợ, hoặc ảnh hỏng, loài không hợp lệ hay khác loài của cây được gắn |
| `409`, `410` | Khóa gửi lại xung đột hoặc chẩn đoán không đủ điều kiện thử lại (`409`), khóa cũ của chẩn đoán đã xóa còn trong thời hạn giữ dấu (`410`) |
| `429` | Vượt giới hạn theo tài khoản/IP hoặc ba chẩn đoán chưa kết thúc của tài khoản ở cấu hình local |
| `503` | Đạt 30 chẩn đoán chưa kết thúc toàn hệ thống ở cấu hình local, hoặc phụ thuộc thiết yếu tạm thời không sẵn sàng |

Kèm `Retry-After` khi giới hạn có thể thử lại. Kiểm tra sức tải theo [kế hoạch kiểm thử](../06-kiem-thu/README.md) trước khi chốt các ngưỡng.

## Quản trị đã triển khai

Nguồn: [router](../../backend/src/modules/admin/router.ts), [OpenAPI](../../backend/src/modules/admin/openapi.ts), [migration 0010](../../backend/migrations/0010_admin.sql).

- Cả bốn route `/admin/accounts` và `/admin/posts` yêu cầu Bearer JWT hợp lệ có `app_metadata.role=admin`. PATCH yêu cầu Origin hợp lệ; vai trò từ claim đã ký được kiểm tra lại trong giao dịch.
- Danh sách nhận `search` tối đa 120 ký tự, `limit` 1–50 mặc định 20 và `cursor`. Tài khoản sắp UUID tăng dần, bài đăng sắp thứ tự tạo giảm dần. Trả `{items,nextCursor}`.
- Tài khoản trả `id,email,displayName,phone,role,disabled`. Tìm theo email/tên. PATCH chỉ nhận `{disabled:boolean}`. Khóa thu hồi phiên, làm nội dung công khai của tài khoản mất quyền đọc. Không cho Admin tự khóa hoặc khóa Admin hoạt động cuối cùng (`409`). Mở lại không khôi phục phiên đã thu hồi.
- Bài quản trị trả `id,plantId,title,note,author,email,createdAt,hidden`. Tìm theo tiêu đề/nội dung/tên/email. PATCH chỉ nhận `{hidden:boolean}`. Tác giả còn thấy trạng thái bị ẩn trong danh sách của mình; sửa bài không tự bỏ trạng thái kiểm duyệt.
- Email/số điện thoại chỉ có ở API quản trị được cấp quyền, không đưa sang phản hồi cộng đồng. Mọi thay đổi ghi audit cùng giao dịch; log không giữ nội dung riêng trước/sau.
- Gán quyền Admin bằng Supabase Admin API trên máy vận hành an toàn, cập nhật `app_metadata.role=admin`. Không có route tự nâng quyền hoặc tài khoản/mật khẩu quản trị mặc định; không dùng `user_metadata` để phân quyền.

CRUD danh mục bệnh/hướng dẫn và dashboard vận hành vẫn là phạm vi sau; chưa có route `/admin/catalog`, `/admin/species` hoặc `/admin/operations` trong bản này.

## Lịch chăm sóc và thông báo trong app

Người dùng đã xác nhận triển khai lịch server. Nguồn: [router](../../backend/src/modules/schedules/router.ts), [recurrence](../../backend/src/modules/schedules/recurrence.ts), [worker](../../backend/src/modules/schedules/worker.ts), [OpenAPI](../../backend/src/modules/schedules/openapi.ts), [migration 0011](../../backend/migrations/0011_schedules.sql), [migration 0016](../../backend/migrations/0016_care_tasks.sql) và [migration 0017](../../backend/migrations/0017_delivery.sql).

| Phương thức và đường dẫn | Hợp đồng |
| --- | --- |
| `GET /schedules` | Lịch của mình chưa xóa; `{items,nextCursor}`, UUID tăng dần, `limit` 1–100 mặc định 100 |
| `POST /schedules` | `201` tạo; `200` trả lại bản cũ khi cùng `clientId` của tài khoản; cây phải thuộc mình và đang theo dõi |
| `PATCH /schedules/{scheduleId}` | `200` cập nhật một hoặc nhiều trường; sai chủ trả `404` |
| `DELETE /schedules/{scheduleId}` | `204` xóa mềm, tắt lịch và bỏ lần chạy tiếp; giữ thông báo đã tạo |
| `GET /notifications` | `{items,nextCursor,unreadCount}` chỉ của mình; mới nhất trước, `limit` 1–50 mặc định 20 |
| `PATCH /notifications/{notificationId}/read` | Gửi `{}`, trả thông báo đã đọc; lặp lại giữ thời điểm đọc đầu tiên |
| `PATCH /notifications/read-all` | Gửi `{}`, trả `{updated}` số thông báo vừa đánh dấu đọc |

Các thao tác ghi yêu cầu Bearer token và Origin hợp lệ. Tạo/sửa/xóa lịch giới hạn tần suất theo tài khoản. Không dùng các route đề xuất cũ `/care-schedules`, `/care-tasks`, `/notification-preferences` hoặc `/push-subscriptions`.

Request tạo lịch gồm `plantId`, `activity`, `title`, `startDate`, `time`, `recurrence`, `interval`, `active`, cùng `clientId` UUID tùy chọn. PATCH nhận các trường tương tự trừ `clientId`; không cho trường lạ. `activity`: `watering|fertilizing|observation|pruning|repotting|custom`. `title` dài 1–120 ký tự, `startDate` là ngày hợp lệ `20xx-MM-DD`, `time` dạng `HH:mm`, `recurrence`: `once|daily|weekly|monthly`, `interval` từ 1 đến 365. Tối đa 500 lịch chưa xóa/tài khoản.

Response lịch thêm `id,nextRunAt,timezone`. Bản này cố định `Asia/Ho_Chi_Minh` (UTC+7), không nhận timezone do client gửi. Lặp theo tháng giữ ngày gốc và dùng ngày cuối tháng ngắn. Worker chạy khoảng 10 giây/lượt, giữ PostgreSQL làm nguồn thật, khóa giao dịch chống xử lý trùng. Sau gián đoạn chỉ nhắc lần gần nhất đã đến hạn rồi tiến tới tương lai, không gửi toàn bộ các lần bỏ lỡ. Lịch một lần trong quá khứ tạo một lời nhắc rồi tắt.

Thông báo trả `id,title,body,plantId,createdAt,readAt`; `unreadCount` tính toàn tài khoản và không phụ thuộc trang hiện tại. Chuông giao diện đọc từ API bằng polling 30 giây. Migration 0017 thêm tùy chọn email, thiết bị Push và hàng đợi chuyển phát; worker thử lại lỗi chuyển phát với số lần giới hạn. Cây lưu trữ hoặc tài khoản bị khóa không phát sinh lời nhắc trong thời gian đó. Nhập lịch cũ từ trình duyệt dùng `clientId` chống trùng theo tài khoản và chỉ xóa bản local sau khi mọi mục nhập thành công. `clientId` đã bị xóa mềm trả `410`, không tự tạo lại.

Các lần lặp được mở rộng qua `GET /tasks?from&to`; trạng thái theo ngày nằm trong `task_completions` với `pending`, `done` hoặc `skipped`. Đánh dấu đã đọc thông báo không hoàn thành công việc chăm sóc. Không có bảng `care_occurrences`, không tự ghi care log khi hoàn tất, và timezone vẫn cố định `Asia/Ho_Chi_Minh`. Email/Web Push cần bật theo tài khoản và cấu hình nhà cung cấp/môi trường.

## Nâng cấp lịch, xác thực và thông báo

Các đường dẫn dưới đây có tiền tố `/api/v1`. Mọi thao tác ghi cần Origin hợp lệ; API được bảo vệ cần access token Supabase trong header Bearer. API lịch, vườn, cộng đồng, quản trị, quét và chat kiểm tra email xác thực ở backend. Hộp thư/đặt lại mật khẩu được Supabase quản lý, không đi qua endpoint OTP riêng của PlantCare.

| API | Hợp đồng |
| --- | --- |
| Supabase Auth SDK | Dùng `signUp`, `signInWithPassword`, `signOut`, `resetPasswordForEmail`, và cập nhật thông tin đăng nhập qua Supabase Auth |
| GET /auth/me | Trả tài khoản PlantCare sau xác minh Bearer JWT và JIT provisioning |
| GET /profile/stats | Số cây đang theo dõi, lần chẩn đoán, bài viết của tài khoản qua plants, diagnoses, posts |
| DELETE /profile | Tạm trả `410 ACCOUNT_DELETION_UNAVAILABLE`; không xóa tài khoản hoặc dữ liệu |
| GET /tasks?from=2028-02-01&to=2028-02-29 | Khoảng ngày bao gồm hai đầu, tối đa 62 ngày. Trả items gồm quy tắc, date, nickname, status. Ngày theo UTC+7 |
| POST /tasks và PATCH hoặc DELETE /tasks/{id} | Dùng cùng cấu trúc với /schedules. Thêm note tối đa 1000 ký tự, remindBefore theo phút (0, 5, 30, 60, 1440), rotation và misting |
| PUT /tasks/{id}/occurrences/{date} | Nhận status bằng pending, done hoặc skipped. Kiểm tra ngày thực sự thuộc quy tắc và tài khoản sở hữu cây |
| GET /tasks/weather?region=hanoi | Trả temperature, rain và provider (`open-meteo` hoặc `met-no`). Cache PostgreSQL: Open-Meteo 15 phút; MET Norway ít nhất 3 giờ và không ngắn hơn `Expires`, gửi `If-Modified-Since` khi có `Last-Modified`. Open-Meteo timeout 8 giây, thử lại một lần với lỗi mạng/timeout/HTTP 5xx; HTTP 429 dùng MET Norway fallback và tôn trọng `Retry-After`. Mã vùng: hanoi, danang, hcm |
| POST /tasks/suggestion | Nhận plantId, region. Kiểm tra chủ cây. Dùng loài, ngày trồng và thời tiết để trả advice, source, temperature, rain và provider. UI ghi nguồn dữ liệu cùng giấy phép CC BY 4.0 |
| GET /notifications | Phân trang theo cursor, trả unreadCount và category cho từng mục (schedule, diagnosis, community, system). plantId có thể rỗng |
| DELETE /notifications/{id} | Xóa một mục thuộc tài khoản. Hai API PATCH đọc từng mục và đọc tất cả vẫn dùng đường dẫn cũ |
| GET hoặc PUT /reminders/preferences | GET trả email, emailAvailable, publicKey. PUT nhận cờ email |
| PUT /reminders/device | Nhận endpoint Push và cờ enabled để đăng ký hoặc bỏ thiết bị của phiên hiện tại |

OTP là mã 6 chữ số dùng một lần, hiệu lực 10 phút. Giới hạn 5 lần sai cho mỗi mã. Lần gửi kế tiếp cách ít nhất 60 giây, tối đa 5 lượt trong cửa sổ trượt 1 giờ theo email, dùng chung cho đăng ký, xác thực, đổi email và khôi phục mật khẩu. Lỗi vượt giới hạn trả 429 và Retry-After. HMAC có ràng buộc mục đích và địa chỉ email. Mã, mật khẩu và khóa nhà cung cấp không được ghi vào log.
