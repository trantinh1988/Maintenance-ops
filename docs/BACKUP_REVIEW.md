# Đánh giá & Đề xuất – Tính năng Backup

## Tổng quan

Hệ thống Backup gồm: **Backup thủ công/tự động** (API + Frontend), **Backup theo lịch** (BackupSchedule + cron), **Restore từ danh sách** hoặc **từ file upload**. Backend dùng Django (MySQL/SQLite), export JSON từng model + (tùy DB) dump SQL + thư mục media.

---

## 1. Các vấn đề / chưa logic

### 1.1 Restore JSON – thứ tự models không đảm bảo

**Vấn đề:** Khi restore bằng JSON, code duyệt `zipf.namelist()` (thứ tự trong file zip, không theo dependency). Django `loaddata` cần load bảng cha trước bảng con (ví dụ: Organization, Role → User → Backup, …). Thứ tự ngẫu nhiên dễ gây lỗi khóa ngoại.

**Đề xuất:** Định nghĩa một danh sách thứ tự restore cố định (trùng với thứ tự backup đã dùng), rồi sắp xếp `json_files` theo thứ tự đó trước khi gọi `loaddata` từng file.

```python
# Ví dụ: trong backup_views.py, thêm constant
RESTORE_MODEL_ORDER = [
    'Organization', 'Role', 'User', 'Building', 'BuildingSystemType', 'SystemType',
    'Equipment', 'MaintenanceSchedule', 'MaintenancePlan', ...
]
# Khi restore: sort json_files theo RESTORE_MODEL_ORDER (model name = tên file bỏ .json)
```

---

### 1.2 Cleanup backup theo schedule – dựa vào description, dễ sai

**Vấn đề:** `run_scheduled_backups._cleanup_old_backups()` xác định backup “thuộc schedule” bằng `description__icontains=f'schedule: {schedule.name}'`. Backup model không có `schedule_id`. Nếu người dùng tạo backup thủ công với mô tả trùng format (ví dụ "Auto backup từ schedule: Daily") thì có thể bị xóa nhầm; ngược lại đổi format mô tả thì cleanup không còn khớp.

**Đề xuất (ưu tiên):** Thêm trường `schedule_id` (FK null=True) vào model `Backup`. Khi tạo backup từ schedule (run_now / run_scheduled_backups) set `backup.schedule_id = schedule`. Cleanup chỉ xóa backup có `schedule_id = schedule` và `status='completed'`, sắp xếp theo `created_at`, giữ đúng `max_backups`.

**Đề xuất (tạm, không đổi DB):** Nếu chưa thêm FK, ít nhất dùng format cố định và chỉ cleanup khi description **bắt đầu** chuỗi đặc biệt (ví dụ `"[Schedule: {id}]"`) để tránh trùng với mô tả người dùng.

---

### 1.3 File handle không đóng khi download

**Vấn đề:** Trong `download()`:

```python
response = FileResponse(open(backup.file_path, 'rb'), content_type='application/zip')
```

File được mở nhưng không đóng tường minh. Trên một số môi trường/phiên bản có thể gây rò rỉ handle khi nhiều request download.

**Đề xuất:** Dùng `FileResponse` với path (Django mở/đóng giúp) hoặc dùng context manager. Ví dụ:

```python
from django.http import FileResponse
# Cách an toàn: mở trong block và để FileResponse đóng khi response đã gửi
with open(backup.file_path, 'rb') as fh:
    response = FileResponse(fh, content_type='application/zip')
    response['Content-Disposition'] = f'attachment; filename="{backup.filename}"'
    return response
# Hoặc dùng as_attachment với path (Django 3.x+)
```

(Lưu ý: với `with open(...)` và `return response` bên trong, file sẽ đóng khi ra khỏi `with` trước khi body gửi xong; nếu server stream từ file handle thì cần cách khác – ví dụ dùng `FileResponse(open(...))` và tài liệu Django nói rằng FileResponse có thể đóng file khi response đã gửi. Kiểm tra tài liệu phiên bản Django bạn dùng.)

Cách an toàn hơn: dùng `FileResponse(open(path,'rb'), as_attachment=True, filename=...)` và kiểm tra docs để đảm bảo file được đóng sau khi gửi response.

---

### 1.4 Tạo backup đồng bộ – dễ timeout

**Vấn đề:** `create_backup` chạy toàn bộ trong request (dump nhiều bảng + media + zip). Backup lớn có thể chạy vài phút → timeout HTTP hoặc proxy, trải nghiệm người dùng kém.

**Đề xuất:**  
- Chạy tạo backup trong task nền (Celery hoặc thread pool).  
- API trả về ngay 202 Accepted, trả về bản ghi Backup với `status='in_progress'`.  
- Frontend polling (hoặc WebSocket) để cập nhật trạng thái; khi `status='completed'` hoặc `'failed'` thì dừng.

---

### 1.5 Endpoint test – lộ thông tin, không cần thiết

**Vấn đề:** `@action(detail=False, methods=['get'], permission_classes=[])` cho endpoint `test` → bất kỳ ai cũng gọi được và nhận `backup_count`, `is_admin`, `user`. Có thể lộ thông tin hệ thống.

**Đề xuất:**  
- Hoặc xóa endpoint `test` nếu chỉ dùng để debug.  
- Hoặc áp dụng `permission_classes = [IsAdminUser]` giống các action khác và chỉ dùng cho admin.

---

### 1.6 Restore MySQL – chưa backup DB hiện tại trước khi ghi đè

**Vấn đề:** Khi restore MySQL, code tạo database mới `backup_db_name` nhưng không dump DB hiện tại vào database đó; sau đó restore file SQL vào `db_name` (DB đang dùng). Nếu file SQL từ mysqldump có `--add-drop-table` thì sẽ drop và tạo lại đúng; nhưng bước “backup DB hiện tại” thực chất chỉ tạo DB rỗng, không copy dữ liệu.

**Đề xuất:** Trước khi restore vào `db_name`, dump DB hiện tại vào `backup_db_name` (mysqldump db_name | mysql backup_db_name) để có bản backup thật của DB trước khi ghi đè. Hoặc ít nhất ghi rõ trong log/response rằng “DB hiện tại đã được thay thế; bản sao an toàn là database X” chỉ khi đã thực sự dump vào X.

---

### 1.7 Mật khẩu DB trong lệnh subprocess

**Vấn đề:** `mysqldump`/`mysql` nhận password qua `--password=...` hoặc `MYSQL_PWD`. Trên một số môi trường có thể lộ trong process list.

**Đề xuất:** Đã dùng `env={**os.environ, 'MYSQL_PWD': db_password}` là hợp lý; tránh truyền `--password=...` trong command line. Có thể thêm cảnh báo trong tài liệu vận hành về việc hạn chế quyền process và bảo vệ file cấu hình.

---

## 2. Điểm hợp lý / ổn

- **Phân quyền:** Chỉ admin (IsAdminUser) mới backup/restore/schedule.  
- **Backup đầy đủ:** Có JSON (từng model), SQL (MySQL/SQLite), và thư mục media; loại trừ thư mục `backups` khỏi media tránh đệ quy.  
- **Restore SQLite/MySQL:** Có backup DB hiện tại (file copy hoặc tạo DB mới) trước khi restore; có fallback sang restore JSON nếu lỗi.  
- **Restore từ file upload:** Kiểm tra .zip, giải nén, logic restore thống nhất với restore từ bản ghi.  
- **Schedule:** Có daily/weekly/monthly, next_run/last_run, max_backups và cleanup.  
- **Model Backup không nằm trong danh sách backup JSON:** Đúng, vì khi restore ta chỉ cần dữ liệu nghiệp vụ, không cần khôi phục lại metadata bản backup cũ.

---

## 3. Tóm tắt đề xuất ưu tiên

| Ưu tiên | Nội dung |
|--------|----------|
| Cao | Sắp xếp thứ tự file JSON khi restore theo dependency (RESTORE_MODEL_ORDER). |
| Cao | Cleanup backup theo schedule: thêm `Backup.schedule_id` (FK) và cleanup theo `schedule_id` + `max_backups`. |
| Trung bình | Đóng file handle an toàn khi download (FileResponse + cách mở/đóng phù hợp). |
| Trung bình | Chạy create_backup trong task nền (Celery/thread) và trả về 202 + polling. |
| Thấp | Bỏ hoặc bảo vệ endpoint test (permission hoặc xóa). |
| Thấp | Khi restore MySQL, thực sự dump DB hiện tại vào backup_db_name trước khi ghi đè. |

Sau khi chỉnh sửa, nên chạy lại: tạo backup → restore (SQLite/MySQL và JSON) → kiểm tra dữ liệu và media; đồng thời test schedule + cleanup với `max_backups`.
