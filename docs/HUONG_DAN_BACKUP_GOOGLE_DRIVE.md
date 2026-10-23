# Hướng dẫn: Backup lên Google Drive

Hệ thống tự đẩy mỗi bản backup lên một thư mục trong **Shared Drive** của Google Workspace công ty. Nếu máy chủ hỏng ổ đĩa hoặc mất file, vẫn còn bản sao trên Google.

Cài đặt một lần, khoảng 15 phút. Người làm cần quyền tạo project trên Google Cloud và quyền tạo Shared Drive trong Google Workspace.

## Vì sao dùng Shared Drive?

Hệ thống đăng nhập Google bằng một **service account**, tức tài khoản dành cho máy, không có mật khẩu và không cần ai đăng nhập lại. Service account không có dung lượng My Drive riêng, nên thư mục backup **phải nằm trong Shared Drive**. Nếu bạn chọn thư mục trong My Drive, nút **Kiểm tra kết nối** sẽ báo lỗi.

## Bước 1: Tạo service account và khóa JSON

1. Mở [Google Cloud Console](https://console.cloud.google.com/) bằng tài khoản công ty.
2. Chọn hoặc tạo project, ví dụ `bao-tri-backup`.
3. Vào **APIs & Services → Library**, tìm **Google Drive API**, bấm **Enable**.
4. Vào **IAM & Admin → Service Accounts → Create service account**:
   - Name: `backup-bao-tri`;
   - bỏ qua phần gán quyền project, bấm **Done**.
5. Mở service account vừa tạo, vào tab **Keys → Add key → Create new key → JSON**. Trình duyệt tải về một file `.json`.
6. Ghi lại email của service account, dạng `backup-bao-tri@<project>.iam.gserviceaccount.com`.

> File JSON là chìa khóa vào thư mục backup. Không gửi qua chat và không lưu lên Drive. Sau khi nạp vào hệ thống thì xóa file trên máy tính. Hệ thống lưu khóa ở dạng mã hóa và không bao giờ hiển thị lại.

## Bước 2: Tạo Shared Drive và cấp quyền

1. Mở [Google Drive](https://drive.google.com/), vào **Shared drives → New**, đặt tên, ví dụ `Backup bảo trì`.
2. Bấm **Manage members**, thêm email service account ở Bước 1, chọn vai trò **Content manager**.
3. Trong Shared Drive, tạo thư mục, ví dụ `may-chu-chinh`.
4. Mở thư mục và sao chép đường dẫn trên thanh địa chỉ, dạng `https://drive.google.com/drive/folders/1AbC…`.

Vai trò **Content manager** cho phép tải lên và đưa bản cũ vào thùng rác. Shared Drive tự xóa hẳn file trong thùng rác sau 30 ngày.

## Bước 3: Cấu hình trong ứng dụng

Vào **Hệ thống → Backup**, tìm khu **Google Drive**:

1. **Chọn file khóa**: chọn file JSON ở Bước 1.
2. **Thư mục trong Shared Drive**: dán đường dẫn ở Bước 2.
3. **Số bản giữ trên Drive**: mặc định 30. Máy chủ chỉ giữ 5 bản gần nhất, Drive giữ lâu hơn.
4. Bật **Tự đẩy bản backup mới** rồi bấm **Lưu cấu hình**. Hệ thống sẽ tự kiểm tra kết nối.
5. Bấm **Đồng bộ ngay** để đẩy các bản backup đang có trên máy chủ.

Cột **Google Drive** trong danh sách backup cho biết bản nào đã lên Drive.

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

Bản backup gồm toàn bộ database. Nó **không gồm file đính kèm** (ảnh hiện trường, PDF biên bản, tài liệu), hiện khoảng 136 MB trong `backend/media/`. Những file này cần được sao lưu riêng.

## Xử lý lỗi thường gặp

| Thông báo | Cách xử lý |
|-----------|------------|
| Thư mục nằm trong My Drive | Tạo thư mục trong Shared Drive (Bước 2) |
| Không tìm thấy thư mục…, hoặc service account chưa được thêm | Thêm email service account vào Shared Drive; kiểm tra lại đường dẫn |
| Service account chỉ có quyền xem | Đổi vai trò thành **Content manager** |
| Google từ chối khóa service account | Khóa đã bị xóa trên Cloud Console; tạo khóa mới (Bước 1.5) và chọn lại file |
| Google Drive API has not been used… | Bật Google Drive API (Bước 1.3) |
