# Hướng dẫn: Backup lên Google Drive

Hệ thống tự đẩy mỗi bản backup lên một thư mục trên Google Drive. Nếu máy chủ hỏng ổ đĩa hoặc mất file, vẫn còn bản sao trên Google.

Cài đặt một lần, khoảng 15 phút. Người làm cần quyền tạo project trên Google Cloud.

## Chọn cách kết nối

| | **Tài khoản Google** (khuyên dùng) | **Service account** |
|---|---|---|
| Đăng nhập bằng | Một tài khoản Google thật (nên tạo riêng, ví dụ `backup@congty.vn`), đồng ý một lần | Khóa JSON của tài khoản máy |
| Thư mục | My Drive hoặc Shared Drive của tài khoản đó | **Bắt buộc** Shared Drive |
| Khi nào dùng | Mọi trường hợp; nhất là khi Google Cloud báo **không được tạo khóa service account** (chính sách tổ chức `iam.disableServiceAccountKeyCreation`, bật sẵn với tổ chức Workspace mới) | Tổ chức cho phép tạo khóa và có Shared Drive |
| Cần làm lại khi | Tài khoản đổi mật khẩu, bị khóa, hoặc gỡ quyền ứng dụng | Khóa bị xóa trên Cloud Console |

Bước 1 (bật Drive API) dùng chung. Sau đó làm **Cách A** hoặc **Cách B**.

## Bước 1: Bật Google Drive API

1. Mở [Google Cloud Console](https://console.cloud.google.com/) bằng tài khoản công ty.
2. Chọn hoặc tạo project, ví dụ `App-Baotri`.
3. Vào **APIs & Services → Library**, tìm **Google Drive API**, bấm **Enable**.

## Cách A: Tài khoản Google (OAuth)

### A1. Màn hình xin quyền (OAuth consent screen)

1. **APIs & Services → OAuth consent screen** (giao diện mới tên **Google Auth Platform → Branding / Audience**).
2. **User type: Internal**, điền tên ứng dụng (ví dụ `Backup bảo trì`) và email hỗ trợ, bấm Lưu.

> Phải chọn **Internal**. Nếu để **External + Testing**, Google tự hủy quyền sau 7 ngày và backup ngừng đẩy. Internal chỉ có khi project thuộc tổ chức Google Workspace; nếu không có lựa chọn này, chọn External rồi bấm **Publish app** (sang In production).

### A2. Tạo OAuth client

1. **APIs & Services → Credentials** (hoặc **Google Auth Platform → Clients**) → **Create credentials → OAuth client ID**.
2. **Application type: Desktop app**, đặt tên, bấm **Create**.
3. Bấm **Download JSON**, hoặc chép **Client ID** và **Client secret**.

> Phải là **Desktop app**. Loại **Web application** sẽ bị từ chối vì hệ thống dùng địa chỉ chuyển về `http://127.0.0.1`.

### A3. Thư mục trên Drive

Đăng nhập Google Drive bằng tài khoản sẽ lưu backup, tạo thư mục (ví dụ `Backup bảo trì`), mở thư mục và sao chép đường dẫn dạng `https://drive.google.com/drive/folders/1AbC…`.

### A4. Kết nối trong ứng dụng

Vào **Hệ thống → Backup → Google Drive**, ở **Cách kết nối** chọn **Tài khoản Google**, bấm **Kết nối tài khoản Google**:

1. Bấm **Chọn file JSON của client** (hoặc dán Client ID và Client Secret) → **Tạo liên kết đăng nhập**.
2. Bấm **Mở trang đăng nhập Google**, chọn đúng tài khoản ở A3, bấm **Tiếp tục / Cho phép**. Nếu Google báo «Google chưa xác minh ứng dụng này» thì bấm **Nâng cao → Đi tới ứng dụng**.
3. Trình duyệt chuyển sang `http://127.0.0.1/?state=…&code=…` và báo **không truy cập được — đây là bình thường**. Chép **toàn bộ địa chỉ** trên thanh trình duyệt, dán vào ô bước 3, bấm **Hoàn tất**.

Liên kết đăng nhập dùng được trong 30 phút. Sau đó dán đường dẫn thư mục, bật **Tự đẩy bản mới**, bấm **Lưu**, rồi bấm **Đồng bộ ngay**.

Hệ thống chỉ lưu Client ID, Client Secret và refresh token ở dạng mã hóa, không bao giờ hiển thị lại.

## Cách B: Service account

### B1. Tạo service account và khóa JSON

1. **IAM & Admin → Service Accounts → Create service account**: Name `backup-bao-tri`, bỏ qua phần gán quyền project, bấm **Done**.
2. Mở service account vừa tạo, tab **Keys → Add key → Create new key → JSON**. Trình duyệt tải về một file `.json`.
3. Ghi lại email của service account, dạng `backup-bao-tri@<project>.iam.gserviceaccount.com`.

> Nếu Google báo không được tạo khóa (Key creation is disabled), tổ chức đang bật chính sách chặn. Dùng **Cách A**.

> File JSON là chìa khóa vào thư mục backup. Không gửi qua chat và không lưu lên Drive. Sau khi nạp vào hệ thống thì xóa file trên máy tính.

### B2. Tạo Shared Drive và cấp quyền

Service account không có dung lượng My Drive riêng, nên thư mục **phải nằm trong Shared Drive**.

1. [Google Drive](https://drive.google.com/) → **Shared drives → New**, ví dụ `Backup bảo trì`.
2. **Manage members**, thêm email service account, vai trò **Content manager** (cho phép tải lên và đưa bản cũ vào thùng rác).
3. Tạo thư mục trong Shared Drive, sao chép đường dẫn.

### B3. Cấu hình trong ứng dụng

**Hệ thống → Backup → Google Drive**, **Cách kết nối: Service account** → **Chọn file khóa**, dán đường dẫn thư mục, bật **Tự đẩy bản mới**, bấm **Lưu**, rồi **Đồng bộ ngay**.

## Cài đặt chung

- **Giữ trên Drive**: mặc định 15 bản. Máy chủ chỉ giữ 5 bản gần nhất, Drive giữ lâu hơn. Bản thừa vào thùng rác, Google tự xóa hẳn sau 30 ngày.
- Cột **Google Drive** trong danh sách backup cho biết bản nào đã lên Drive.

## Vận hành hằng ngày

- **Tự động.** Worker `backup-cron` kiểm tra mỗi phút và đẩy bản mới ngay sau khi backup xong.
- **Khi lỗi.** Hệ thống thử lại tối đa 3 lần, mỗi lần cách nhau 30 phút. Nếu vẫn lỗi, nó gửi **cảnh báo Telegram** cho người nhận cảnh báo hệ thống. Bạn cũng bấm được **Đẩy lên Drive** ở từng dòng để thử lại ngay.
- **Kiểm tra khôi phục.** Mỗi ngày, tác vụ **Kiểm tra bản backup** mở bản mới nhất và kiểm tra:
  - file zip không hỏng;
  - `database.sql` hợp lệ và có đủ bảng chính;
  - bản sao trên Drive vẫn còn.

  Kết quả xem ở **Hệ thống → Cấu hình máy chủ → Tác vụ nền**.

## Khôi phục từ Google Drive

1. **Hệ thống → Backup → Google Drive → Bản trên Drive**.
2. Bấm **Tải về máy chủ** ở bản cần dùng.
3. Bản đó xuất hiện trong danh sách backup. Bấm **Khôi phục** như bình thường.

Khôi phục nên làm ngay sau khi tải về. Máy chủ chỉ giữ 5 bản gần nhất, nên lần backup kế tiếp có thể xóa bản cũ vừa tải.

## Giới hạn hiện tại

Bản backup gồm toàn bộ database. Nó **không gồm file đính kèm** (ảnh hiện trường, PDF biên bản, tài liệu) trong `backend/media/`. Những file này cần được sao lưu riêng.

## Xử lý lỗi thường gặp

| Thông báo | Cách xử lý |
|-----------|------------|
| Quyền truy cập Google Drive đã bị thu hồi hoặc hết hạn | Bấm **Kết nối lại** (Cách A4). Nếu lặp lại sau 7 ngày: màn hình xin quyền đang ở Testing, đổi sang Internal hoặc Publish (A1) |
| OAuth client phải là loại "Desktop app" | Tạo client mới loại Desktop app (A2) |
| Client ID / Client Secret không đúng | Client đã bị xóa hoặc chép thiếu; tải lại file JSON |
| Không thấy mã xác nhận | Dán **cả** địa chỉ trên thanh trình duyệt, bắt đầu bằng `http://127.0.0.1` |
| Tài khoản Google đã kết nối chỉ có quyền xem | Thư mục là của người khác chia sẻ; cấp quyền **Người chỉnh sửa** hoặc tạo thư mục trong Drive của chính tài khoản đó |
| Thư mục nằm trong My Drive | (Service account) Tạo thư mục trong Shared Drive (B2), hoặc chuyển sang Cách A |
| Không tìm thấy thư mục… | Kiểm tra lại đường dẫn; với service account, thêm email vào Shared Drive |
| Service account chỉ có quyền xem | Đổi vai trò thành **Content manager** |
| Google từ chối khóa service account | Khóa đã bị xóa trên Cloud Console; tạo khóa mới (B1) và chọn lại file |
| Google Drive API has not been used… | Bật Google Drive API (Bước 1) |
