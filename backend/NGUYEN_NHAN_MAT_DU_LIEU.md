# Nguyên nhân mất dữ liệu

## Vấn đề

Khi chuyển từ **MySQL** sang **SQLite**, dữ liệu bị mất vì:

### 1. MySQL và SQLite là 2 database khác nhau

- **MySQL**: Server-based database
  - Dữ liệu lưu trên MySQL server (localhost:3306)
  - Database name: `maintenance_ops`
  - Cần MySQL server chạy để truy cập

- **SQLite**: File-based database
  - Dữ liệu lưu trong file `db.sqlite3` (trong thư mục backend)
  - Không cần server, chỉ cần file
  - File mới tạo sẽ **RỖNG**, không có dữ liệu từ MySQL

### 2. Cấu hình hiện tại

Trong `settings.py` dòng 71:
```python
USE_SQLITE_FOR_TESTING = os.getenv('USE_SQLITE', 'True').lower() == 'true'
```

**Vấn đề**: Mặc định là `'True'` (string), nên nếu không set biến môi trường `USE_SQLITE`, hệ thống sẽ **luôn dùng SQLite**.

Khi MySQL server không chạy:
- Django tự động chuyển sang SQLite
- Tạo file `db.sqlite3` mới (rỗng)
- Chạy migrations tạo schema (bảng) nhưng **KHÔNG có dữ liệu**
- → **MẤT DỮ LIỆU**

### 3. Dữ liệu không tự động chuyển

Django **KHÔNG tự động** copy dữ liệu từ MySQL sang SQLite khi chuyển database. Bạn cần:
- Export dữ liệu từ MySQL (dump/backup)
- Import vào SQLite (restore)
- Hoặc dùng tool migrate data

## Giải pháp

### ✅ Khôi phục ngay lập tức

**Cách 1: Khôi phục từ backup (nếu có)**
```bash
cd backend
python manage.py restore_data --from-backup "media/backups/backup_20260115_095112.zip"
```

**Cách 2: Tạo lại dữ liệu mẫu**
```bash
cd backend
python manage.py restore_data --recreate --force
```

### ✅ Tránh mất dữ liệu trong tương lai

**1. Sửa cấu hình mặc định**

Trong `settings.py`, đổi dòng 71:
```python
# TRƯỚC (SAI):
USE_SQLITE_FOR_TESTING = os.getenv('USE_SQLITE', 'True').lower() == 'true'

# SAU (ĐÚNG):
USE_SQLITE_FOR_TESTING = os.getenv('USE_SQLITE', 'False').lower() == 'true'
```

**2. Backup định kỳ**

- Sử dụng tính năng backup trong hệ thống (trang Backup)
- Hoặc backup MySQL database thủ công:
  ```bash
  mysqldump -u root -p maintenance_ops > backup.sql
  ```

**3. Kiểm tra database đang dùng**

Trước khi chạy migrations, kiểm tra:
```bash
python manage.py shell -c "from django.conf import settings; print('Database:', settings.DATABASES['default']['ENGINE'])"
```

**4. Không chuyển database khi có dữ liệu quan trọng**

- Luôn backup trước khi chuyển
- Test trên database copy trước
- Chỉ chuyển khi thực sự cần thiết

## Khuyến nghị

1. **Production**: Luôn dùng MySQL
2. **Development**: Có thể dùng SQLite để test nhanh
3. **Backup**: Backup định kỳ (hàng ngày/tuần)
4. **Migration**: Luôn backup trước khi migrate

## Kiểm tra dữ liệu hiện tại

```bash
# Kiểm tra database đang dùng
python manage.py shell -c "from django.conf import settings; print('Engine:', settings.DATABASES['default']['ENGINE']); print('Name:', settings.DATABASES['default']['NAME'])"

# Đếm số lượng records
python manage.py shell -c "from app.models import User, Building, Organization; print(f'Users: {User.objects.count()}'); print(f'Buildings: {Building.objects.count()}'); print(f'Organizations: {Organization.objects.count()}')"
```
