# Hướng dẫn Export Dữ liệu thành SQL Seed

## Tổng quan

Hướng dẫn này giải thích cách export toàn bộ dữ liệu từ database thành file SQL để làm dữ liệu mặc định (seed data) cho hệ thống.

## Mục đích

- **Tạo dữ liệu mặc định**: Export dữ liệu hiện tại để làm seed data cho môi trường mới
- **Backup dữ liệu**: Lưu trữ dữ liệu dưới dạng SQL file
- **Chia sẻ dữ liệu**: Chia sẻ dữ liệu mẫu với team hoặc deploy lên môi trường mới
- **Khôi phục nhanh**: Import lại dữ liệu khi cần reset database

## Các phương pháp Export

### Phương pháp 1: Sử dụng Management Command (Khuyến nghị)

Management command `export_sql_seed` được tích hợp sẵn trong hệ thống, hỗ trợ cả MySQL và SQLite.

#### Export từ Docker Container

```bash
# Export dữ liệu (chỉ data, không có CREATE TABLE)
docker exec maintenance_ops_backend python manage.py export_sql_seed --output seed_data.sql

# Export dữ liệu + cấu trúc bảng (bao gồm CREATE TABLE)
docker exec maintenance_ops_backend python manage.py export_sql_seed --output seed_data.sql --include-structure

# Export chỉ cấu trúc, không có dữ liệu
docker exec maintenance_ops_backend python manage.py export_sql_seed --output schema_only.sql --include-structure --no-data
```

#### Export từ Host Machine (Windows)

```bash
cd backend

# Set biến môi trường cho MySQL
set DJANGO_SETTINGS_MODULE=maintenance_ops.settings

# Export dữ liệu
python manage.py export_sql_seed --output seed_data.sql

# Export với cấu trúc
python manage.py export_sql_seed --output seed_data.sql --include-structure
```

#### Export từ SQLite

```bash
cd backend

# Set biến môi trường cho SQLite
set DJANGO_SETTINGS_MODULE=maintenance_ops.settings_portable

# Export dữ liệu
python manage.py export_sql_seed --output seed_data.sqlite.sql --include-structure
```

### Phương pháp 2: Sử dụng mysqldump trực tiếp

#### Từ Docker Container

```bash
# Export toàn bộ database (structure + data)
docker exec maintenance_ops_mysql mysqldump -u root -proot123 \
  --single-transaction \
  --routines \
  --triggers \
  --events \
  --default-character-set=utf8mb4 \
  maintenance_ops > seed_data.sql

# Export chỉ dữ liệu (không có CREATE TABLE)
docker exec maintenance_ops_mysql mysqldump -u root -proot123 \
  --single-transaction \
  --no-create-info \
  --complete-insert \
  --extended-insert \
  maintenance_ops > seed_data_only.sql

# Export chỉ cấu trúc (không có dữ liệu)
docker exec maintenance_ops_mysql mysqldump -u root -proot123 \
  --no-data \
  --routines \
  --triggers \
  --events \
  maintenance_ops > schema_only.sql
```

#### Từ Host Machine (nếu đã cài MySQL client)

```bash
# Export từ host
mysqldump -h localhost -P 3307 -u root -proot123 \
  --single-transaction \
  --routines \
  --triggers \
  --events \
  --default-character-set=utf8mb4 \
  maintenance_ops > seed_data.sql
```

### Phương pháp 3: Sử dụng tính năng Backup trong hệ thống

1. Đăng nhập với quyền Admin
2. Vào menu: **Hệ thống > Backup**
3. Click **Tạo Backup**
4. Download file backup (.zip)
5. Giải nén file backup, tìm file `database.sql` bên trong

## Import lại dữ liệu từ SQL Seed

### Import vào MySQL Container

```bash
# Import từ file SQL
docker exec -i maintenance_ops_mysql mysql -u root -proot123 maintenance_ops < seed_data.sql

# Hoặc từ host
mysql -h localhost -P 3307 -u root -proot123 maintenance_ops < seed_data.sql
```

### Import vào SQLite

```bash
cd backend
set DJANGO_SETTINGS_MODULE=maintenance_ops.settings_portable

# SQLite không hỗ trợ import SQL trực tiếp từ MySQL
# Nên sử dụng Django loaddata với JSON hoặc dùng restore_data command
python manage.py restore_data --from-backup backup_file.zip
```

## Quy trình làm việc với SQL Seed

### 1. Tạo SQL Seed từ dữ liệu hiện tại

```bash
# Bước 1: Export dữ liệu hiện tại
docker exec maintenance_ops_backend python manage.py export_sql_seed --output seed_data.sql --include-structure

# Bước 2: Kiểm tra file đã tạo
ls -lh seed_data.sql

# Bước 3: Xem nội dung (tùy chọn)
head -n 50 seed_data.sql
```

### 2. Sử dụng SQL Seed cho môi trường mới

```bash
# Bước 1: Tạo database mới (nếu chưa có)
docker exec maintenance_ops_mysql mysql -u root -proot123 -e "CREATE DATABASE IF NOT EXISTS maintenance_ops_new CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# Bước 2: Import seed data
docker exec -i maintenance_ops_mysql mysql -u root -proot123 maintenance_ops_new < seed_data.sql

# Bước 3: Chạy migrations (nếu cần)
docker exec maintenance_ops_backend python manage.py migrate
```

### 3. Reset database về trạng thái seed

```bash
# ⚠️ CẢNH BÁO: Thao tác này sẽ XÓA TẤT CẢ dữ liệu hiện tại!

# Bước 1: Xóa database
docker exec maintenance_ops_mysql mysql -u root -proot123 -e "DROP DATABASE IF EXISTS maintenance_ops;"

# Bước 2: Tạo lại database
docker exec maintenance_ops_mysql mysql -u root -proot123 -e "CREATE DATABASE maintenance_ops CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# Bước 3: Import seed data
docker exec -i maintenance_ops_mysql mysql -u root -proot123 maintenance_ops < seed_data.sql

# Bước 4: Chạy migrations
docker exec maintenance_ops_backend python manage.py migrate
```

## Tạo SQL Seed từ dữ liệu mẫu (init_db)

Nếu bạn muốn tạo SQL seed từ dữ liệu được tạo bởi `init_db`:

```bash
# Bước 1: Reset database về trạng thái rỗng
docker exec maintenance_ops_mysql mysql -u root -proot123 -e "DROP DATABASE IF EXISTS maintenance_ops;"
docker exec maintenance_ops_mysql mysql -u root -proot123 -e "CREATE DATABASE maintenance_ops CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# Bước 2: Chạy migrations
docker exec maintenance_ops_backend python manage.py migrate

# Bước 3: Tạo dữ liệu mẫu
docker exec maintenance_ops_backend python manage.py init_db

# Bước 4: Export thành SQL seed
docker exec maintenance_ops_backend python manage.py export_sql_seed --output seed_data.sql --include-structure
```

## Lưu trữ và Quản lý SQL Seed Files

### Cấu trúc thư mục đề xuất

```
Maintenance-ops/
├── backend/
│   ├── seeds/                    # Thư mục chứa seed files
│   │   ├── seed_data.sql        # Seed data đầy đủ
│   │   ├── seed_data_minimal.sql # Seed data tối thiểu
│   │   └── schema_only.sql      # Chỉ cấu trúc
│   └── ...
```

### Git Management

**Nên commit:**
- `seed_data.sql` - Dữ liệu mẫu cho development
- `schema_only.sql` - Cấu trúc database

**KHÔNG nên commit:**
- File seed chứa dữ liệu production thực tế
- File seed chứa thông tin nhạy cảm

### Version Control

```bash
# Đặt tên file với version
seed_data_v1.0.sql
seed_data_v1.1.sql

# Hoặc với ngày tháng
seed_data_20260115.sql
```

## Troubleshooting

### Lỗi: mysqldump not found

**Giải pháp:** Sử dụng Docker exec hoặc cài MySQL client

```bash
# Windows: Download MySQL Installer
# Linux: sudo apt-get install mysql-client
# Mac: brew install mysql-client
```

### Lỗi: Permission denied

**Giải pháp:** Kiểm tra quyền ghi file

```bash
# Windows: Chạy PowerShell/CMD với quyền Administrator
# Linux/Mac: sudo chmod 755 thư_mục_output
```

### Lỗi: Character encoding

**Giải pháp:** Đảm bảo sử dụng utf8mb4

```bash
# Thêm --default-character-set=utf8mb4 vào mysqldump
mysqldump ... --default-character-set=utf8mb4 ...
```

### File SQL quá lớn

**Giải pháp:** Nén file hoặc export từng bảng

```bash
# Nén file
gzip seed_data.sql  # Linux/Mac
# Hoặc dùng 7-Zip trên Windows

# Export từng bảng
mysqldump ... maintenance_ops table1 table2 > partial.sql
```

## Best Practices

1. **Backup trước khi import**: Luôn backup dữ liệu hiện tại trước khi import seed
2. **Test trên môi trường dev**: Test import/export trên dev trước khi dùng production
3. **Document seed data**: Ghi chú rõ seed data chứa gì, khi nào tạo
4. **Version control**: Quản lý version của seed files
5. **Security**: Không commit seed data chứa thông tin nhạy cảm
6. **Regular updates**: Cập nhật seed data định kỳ khi có thay đổi

## Tài liệu tham khảo

- [MySQL mysqldump Documentation](https://dev.mysql.com/doc/refman/8.0/en/mysqldump.html)
- [Django dumpdata Documentation](https://docs.djangoproject.com/en/stable/ref/django-admin/#dumpdata)
- README.md - Phần "Quản lý Database"
