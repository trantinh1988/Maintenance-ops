# Maintenance Ops Platform

**Hệ thống quản lý bảo trì & dự án kỹ thuật**

Hệ thống quản lý toàn diện cho việc bảo trì công trình, thiết bị kỹ thuật, sự cố và dự án của Công Ty TNHH TV TM DV Gia Bảo.

---

## 📋 Mục lục

1. [Tổng quan hệ thống](#tổng-quan-hệ-thống)
2. [Yêu cầu hệ thống](#yêu-cầu-hệ-thống)
3. [Cài đặt và Khởi động](#cài-đặt-và-khởi-động)
4. [Hướng dẫn vận hành](#hướng-dẫn-vận-hành)
5. [Cấu trúc dự án](#cấu-trúc-dự án)
6. [Tính năng chính](#tính-năng-chính)
7. [API Documentation](#api-documentation)
8. [Troubleshooting](#troubleshooting)
9. [Bảo trì và Backup](#bảo-trì-và-backup)

---

## 🎯 Tổng quan hệ thống

### Mục tiêu

Hệ thống được thiết kế để quản lý:
- **Bảo trì công trình** (chuỗi Coopmart và các công trình khác)
- **Quản lý thiết bị kỹ thuật** (Camera, Báo động, Báo cháy, PCCC, Access Control, v.v.)
- **Quản lý sự cố** với khả năng chuyển giao và theo dõi
- **Quản lý sửa chữa** thiết bị với bảo hành và chi phí
- **Quản lý công việc thi công** và phân công nhân viên
- **Báo cáo & cảnh báo** tự động với thống kê chi tiết

### Kiến trúc hệ thống

#### Backend
- **Framework**: Django 6.0 + Django REST Framework 3.14
- **Database**: MySQL 8.0 (Production) / SQLite3 (Testing/Portable)
- **Authentication**: JWT (djangorestframework-simplejwt)
- **API Documentation**: Tự động tại `/api/docs` (Swagger)

#### Frontend
- **Framework**: React 18 + Vite 5
- **UI Library**: Ant Design 5
- **State Management**: Zustand
- **Routing**: React Router v6
- **HTTP Client**: Axios

#### Infrastructure
- **Containerization**: Docker + Docker Compose
- **Database**: MySQL 8.0 với UTF8MB4
- **Portable Version**: Hỗ trợ chạy không cần Docker (SQLite)

---

## 💻 Yêu cầu hệ thống

### Yêu cầu tối thiểu

#### Cho Docker (Khuyến nghị)
- **OS**: Windows 10/11, Linux, macOS
- **Docker Desktop**: Version 20.10 trở lên
- **RAM**: Tối thiểu 4GB (khuyến nghị 8GB)
- **Disk**: Tối thiểu 10GB trống
- **Network**: Kết nối Internet để tải Docker images

#### Cho Portable Version (SQLite)
- **OS**: Windows 10/11
- **Python**: 3.8 trở lên
- **Node.js**: 18.x trở lên
- **RAM**: Tối thiểu 2GB
- **Disk**: Tối thiểu 5GB trống

---

## 🚀 Cài đặt và Khởi động

### Phương pháp 1: Docker Compose (Khuyến nghị)

#### Bước 1: Clone repository
```bash
git clone <repository-url>
cd Maintenance-ops
```

#### Bước 2: Khởi động hệ thống
```bash
# Windows
start-dev.bat

# Hoặc Linux/Mac
docker-compose up -d
```

Hệ thống sẽ tự động:
1. Tải và khởi động MySQL container
2. Tải và khởi động Backend container (Django)
3. Tải và khởi động Frontend container (React)
4. Chạy migrations tự động
5. Seed dữ liệu mẫu (nếu cần)

#### Bước 3: Kiểm tra trạng thái
```bash
docker-compose ps
```

#### Bước 4: Truy cập hệ thống
- **Frontend**: http://localhost:3000
- **Backend API**: http://localhost:8000/api/
- **Django Admin**: http://localhost:8000/admin/
- **API Docs**: http://localhost:8000/api/docs

### Phương pháp 2: Portable Version (SQLite)

**⚠️ Lưu ý**: Cần cài đặt Python trước. Xem hướng dẫn chi tiết: **[HUONG_DAN_CAI_DAT_PYTHON.md](./HUONG_DAN_CAI_DAT_PYTHON.md)**

#### Bước 1: Cài đặt Python dependencies

**Cách 1: Sử dụng script tự động (Khuyến nghị)**
```bash
cd backend
install_dependencies.bat
```

**Cách 2: Cài đặt thủ công**
```bash
cd backend
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

#### Bước 2: Cấu hình SQLite
```bash
# Set biến môi trường để dùng SQLite
set DJANGO_SETTINGS_MODULE=maintenance_ops.settings_portable

# Chạy migrations
migrate_sqlite.bat
```

#### Bước 3: Khởi động Backend
```bash
runserver_sqlite.bat
```

Backend sẽ chạy tại: http://localhost:8000

#### Bước 4: Khởi động Frontend
```bash
cd frontend
npm install
npm run dev
```

Frontend sẽ chạy tại: http://localhost:5173

### Tài khoản mặc định

```
Admin:
  Username: admin
  Password: admin123

Manager:
  Username: manager
  Password: manager123

Technician:
  Username: tech1
  Password: tech123
```

**⚠️ Lưu ý**: Đổi mật khẩu ngay sau lần đăng nhập đầu tiên trong môi trường production!

---

## 🌐 Triển khai Web UI trên máy khác

Để cho phép nhiều người dùng truy cập Web UI từ các máy tính khác nhau trong mạng LAN hoặc qua Internet, vui lòng tham khảo hướng dẫn chi tiết:

📖 **[Xem hướng dẫn chi tiết: HUONG_DAN_TRIEN_KHAI_WEB_UI.md](./HUONG_DAN_TRIEN_KHAI_WEB_UI.md)**

Hướng dẫn này bao gồm:
- ✅ 3 phương án triển khai (Development Mode, Production với Nginx, Docker Compose)
- ✅ Cấu hình Backend và Frontend để chấp nhận kết nối từ máy khác
- ✅ Cấu hình Firewall cho Windows, Linux, và Router
- ✅ Hướng dẫn cấu hình Nginx cho production
- ✅ Troubleshooting các lỗi thường gặp
- ✅ Khuyến nghị bảo mật cho production

**Tóm tắt nhanh:**
1. Lấy IP máy chủ: `ipconfig` (Windows) hoặc `ifconfig` (Linux/Mac)
2. Cấu hình Backend: `ALLOWED_HOSTS = ['*']` và chạy với `0.0.0.0:8000`
3. Tạo `frontend/.env`: `VITE_API_URL=http://IP_MÁY_CHỦ:8000/api`
4. Mở Firewall: Port 8000 (Backend) và 3000 (Frontend)
5. Truy cập từ máy khác: `http://IP_MÁY_CHỦ:3000`

---

## 🔧 Hướng dẫn vận hành

### 1. Quản lý Docker Services

#### Xem logs
```bash
# Tất cả services
docker-compose logs -f

# Chỉ backend
docker-compose logs -f backend

# Chỉ frontend
docker-compose logs -f frontend

# Chỉ MySQL
docker-compose logs -f mysql
```

#### Dừng hệ thống
```bash
# Dừng nhưng giữ data
docker-compose stop

# Dừng và xóa containers (giữ data)
docker-compose down

# Dừng và xóa tất cả bao gồm volumes (XÓA DATA!)
docker-compose down -v
```

#### Khởi động lại
```bash
# Khởi động lại tất cả
docker-compose restart

# Khởi động lại một service cụ thể
docker-compose restart backend
```

#### Rebuild containers
```bash
# Rebuild khi có thay đổi code
docker-compose build

# Rebuild và khởi động lại
docker-compose up -d --build
```

### 2. Quản lý Database

#### Backup Database (MySQL)
```bash
# Backup từ container
docker exec maintenance_ops_mysql mysqldump -u root -proot123 maintenance_ops > backup_$(date +%Y%m%d_%H%M%S).sql

# Hoặc sử dụng tính năng Backup trong hệ thống (Menu: Hệ thống > Backup)
```

#### Restore Database
```bash
# Restore vào container
docker exec -i maintenance_ops_mysql mysql -u root -proot123 maintenance_ops < backup_file.sql
```

#### Export dữ liệu thành SQL Seed (Dữ liệu mặc định)

**Cách 1: Sử dụng Management Command (Khuyến nghị)**

```bash
# Export từ container (Docker)
docker exec maintenance_ops_backend python manage.py export_sql_seed --output seed_data.sql

# Export từ host (Windows)
cd backend
set DJANGO_SETTINGS_MODULE=maintenance_ops.settings
python manage.py export_sql_seed --output seed_data.sql

# Export với cấu trúc bảng (CREATE TABLE)
python manage.py export_sql_seed --output seed_data.sql --include-structure

# Chỉ export cấu trúc, không có dữ liệu
python manage.py export_sql_seed --output schema_only.sql --include-structure --no-data
```

**Cách 2: Sử dụng mysqldump trực tiếp**

```bash
# Từ container MySQL
docker exec maintenance_ops_mysql mysqldump -u root -proot123 --single-transaction --routines --triggers maintenance_ops > seed_data.sql

# Từ host (nếu đã cài MySQL client)
mysqldump -h localhost -P 3307 -u root -proot123 --single-transaction --routines --triggers maintenance_ops > seed_data.sql
```

**Cách 3: Export từ SQLite**

```bash
cd backend
set DJANGO_SETTINGS_MODULE=maintenance_ops.settings_portable
python manage.py export_sql_seed --output seed_data.sqlite.sql --include-structure
```

**Import lại dữ liệu từ SQL Seed:**

```bash
# Import vào MySQL container
docker exec -i maintenance_ops_mysql mysql -u root -proot123 maintenance_ops < seed_data.sql

# Hoặc từ host
mysql -h localhost -P 3307 -u root -proot123 maintenance_ops < seed_data.sql
```

**Lưu ý:**
- File SQL seed có thể được dùng để khởi tạo database mới với dữ liệu mặc định
- Nên backup trước khi import để tránh mất dữ liệu hiện tại
- File seed nên được commit vào Git để chia sẻ với team

📖 **[Xem hướng dẫn chi tiết: HUONG_DAN_EXPORT_SQL_SEED.md](./docs/HUONG_DAN_EXPORT_SQL_SEED.md)**

**Script tiện ích (Windows):**
- `backend/export_sql_seed.bat` - Export dữ liệu thành SQL seed
- `backend/import_sql_seed.bat` - Import SQL seed vào database

#### Xem kết nối Database
```bash
# Kết nối MySQL từ host
mysql -h localhost -P 3307 -u root -proot123 maintenance_ops
```

#### Reset Database (XÓA TẤT CẢ DATA!)
```bash
# Dừng containers
docker-compose down -v

# Xóa volume
docker volume rm maintenance-ops_mysql_data

# Khởi động lại
docker-compose up -d
```

### 3. Quản lý Migrations

#### Tạo migrations mới
```bash
# Vào backend container
docker exec -it maintenance_ops_backend bash

# Tạo migrations
python manage.py makemigrations

# Áp dụng migrations
python manage.py migrate
```

#### Hoặc từ host (Windows)
```bash
cd backend
set DJANGO_SETTINGS_MODULE=maintenance_ops.settings
python manage.py makemigrations
python manage.py migrate
```

### 4. Quản lý Static Files và Media

#### Collect static files
```bash
docker exec maintenance_ops_backend python manage.py collectstatic --noinput
```

#### Media files
- Media files được lưu tại: `backend/media/`
- Bao gồm: ảnh sửa chữa, file backup, v.v.
- Backup định kỳ thư mục này

### 5. Monitoring và Health Check

#### Kiểm tra health của services
```bash
# Backend health
curl http://localhost:8000/api/

# Frontend health
curl http://localhost:3000

# MySQL health
docker exec maintenance_ops_mysql mysqladmin -u root -proot123 ping
```

#### Xem resource usage
```bash
docker stats
```

### 6. Cấu hình môi trường

#### Backend Environment Variables
Tạo file `.env` trong thư mục `backend/`:
```env
# Database
MYSQL_HOST=mysql
MYSQL_DATABASE=maintenance_ops
MYSQL_USER=root
MYSQL_ROOT_PASSWORD=root123
MYSQL_PORT=3306

# Django
SECRET_KEY=your-secret-key-change-in-production
DEBUG=True
ALLOWED_HOSTS=*

# Optional: Use SQLite for testing
USE_SQLITE=False
```

#### Frontend Environment Variables
Tạo file `.env` trong thư mục `frontend/`:
```env
VITE_API_URL=http://localhost:8000/api
```

---

## 📁 Cấu trúc dự án

```
Maintenance-ops/
│
├── backend/                           # Django Backend API
│   ├── app/                          # Main Django application
│   │   ├── models.py                 # Database models (User, Building, Equipment, Maintenance, etc.)
│   │   ├── views.py                  # API ViewSets (REST endpoints)
│   │   ├── serializers.py            # DRF Serializers (data validation)
│   │   ├── urls.py                   # API URL routing
│   │   ├── permissions.py            # Permission classes (role-based access)
│   │   ├── auth_views.py              # Authentication views (JWT login)
│   │   ├── backup_views.py           # Backup & restore API endpoints
│   │   ├── backup_schedule_views.py  # Scheduled backup management
│   │   ├── config.py                 # Application configuration
│   │   ├── constants.py              # Constants và enums
│   │   ├── admin.py                  # Django admin configuration
│   │   ├── apps.py                   # App configuration
│   │   │
│   │   ├── migrations/                # Database migrations (58 files)
│   │   │   └── *.py                  # Migration files từ 0001 đến 0057
│   │   │
│   │   ├── management/               # Custom Django management commands
│   │   │   └── commands/
│   │   │       ├── init_db.py        # Initialize database với sample data
│   │   │       ├── restore_data.py    # Restore từ backup
│   │   │       ├── run_scheduled_backups.py  # Chạy backup theo lịch
│   │   │       ├── export_sql_seed.py       # Export SQL seed data
│   │   │       ├── add_organization.py      # Thêm organization
│   │   │       ├── reset_password.py        # Reset user password
│   │   │       └── ...                       # Các commands khác
│   │   │
│   │   └── services/                  # Business logic services
│   │       └── user_service.py       # User-related business logic
│   │
│   ├── maintenance_ops/               # Django project settings
│   │   ├── __init__.py
│   │   ├── settings.py                # Production settings (MySQL)
│   │   ├── settings_portable.py       # Portable settings (SQLite)
│   │   ├── urls.py                    # Root URL configuration
│   │   └── wsgi.py                    # WSGI application entry point
│   │
│   ├── media/                         # Uploaded media files
│   │   ├── backups/                   # Backup files (.zip)
│   │   ├── maintenance_reports/       # PDF reports (theo năm/tháng)
│   │   ├── personnel/                 # Personnel photos
│   │   │   └── inspection/           # Inspection images
│   │   └── repairs/                   # Repair photos
│   │       ├── before/                # Ảnh trước sửa chữa
│   │       └── after/                 # Ảnh sau sửa chữa
│   │
│   ├── logs/                          # Application logs
│   │   └── django.log                 # Django application log
│   │
│   ├── management/                     # Additional management commands
│   │   └── commands/
│   │       └── check_db_structure.py  # Kiểm tra cấu trúc database
│   │
│   ├── init.sql/                      # SQL initialization scripts
│   │
│   ├── manage.py                      # Django management script
│   ├── requirements.txt               # Python dependencies
│   ├── Dockerfile                     # Backend Docker image
│   ├── entrypoint.sh                  # Docker entrypoint script
│   ├── db.sqlite3                     # SQLite database (portable mode)
│   ├── seed_data.sql                  # SQL seed data file
│   │
│   └── *.bat                          # Windows batch scripts
│       ├── install_dependencies.bat   # Cài đặt Python dependencies
│       ├── migrate_sqlite.bat         # Chạy migrations SQLite
│       ├── migrate_mysql.bat          # Chạy migrations MySQL
│       ├── runserver_sqlite.bat       # Chạy server SQLite
│       ├── setup.bat                  # Setup script
│       ├── check_python.bat           # Kiểm tra Python
│       ├── check_and_migrate.bat      # Kiểm tra và migrate
│       ├── makemigrations_app.bat     # Tạo migrations
│       ├── export_sql_seed.bat        # Export SQL seed
│       └── import_sql_seed.bat        # Import SQL seed
│
├── frontend/                          # React Frontend UI
│   ├── src/
│   │   ├── pages/                     # Page components
│   │   │   ├── Login.jsx              # Trang đăng nhập
│   │   │   ├── Dashboard.jsx          # Dashboard tổng quan
│   │   │   ├── Buildings.jsx          # Quản lý công trình
│   │   │   ├── BuildingDashboard.jsx  # Dashboard công trình
│   │   │   ├── Equipment.jsx          # Quản lý thiết bị
│   │   │   ├── Maintenance.jsx       # Quản lý bảo trì
│   │   │   ├── MaintenancePlan.jsx   # Kế hoạch bảo trì
│   │   │   ├── MaintenanceExecution.jsx  # Thực hiện bảo trì
│   │   │   ├── MaintenanceHistory.jsx    # Lịch sử bảo trì
│   │   │   ├── MaintenanceReports.jsx     # Báo cáo bảo trì
│   │   │   ├── Incidents.jsx          # Quản lý sự cố
│   │   │   ├── Repairs.jsx            # Quản lý sửa chữa
│   │   │   ├── RepairRevenue.jsx      # Doanh thu sửa chữa
│   │   │   ├── ConstructionWork.jsx   # Công việc thi công
│   │   │   ├── WarrantyProjects.jsx   # Dự án bảo hành
│   │   │   ├── Reports.jsx           # Báo cáo tổng hợp
│   │   │   ├── WorkSchedule.jsx       # Lịch công tác
│   │   │   ├── Assignments.jsx        # Phân công công việc
│   │   │   ├── Personnel.jsx          # Quản lý nhân sự
│   │   │   ├── Users.jsx              # Quản lý người dùng
│   │   │   ├── AdminUsers.jsx         # Quản lý admin
│   │   │   ├── EmployeeUsers.jsx      # Quản lý nhân viên
│   │   │   ├── Permissions.jsx        # Phân quyền
│   │   │   ├── Backup.jsx             # Backup & restore
│   │   │   └── SystemDetails.jsx      # Chi tiết hệ thống
│   │   │
│   │   │   └── Maintenance/           # Maintenance utilities
│   │   │       ├── constants.js       # Constants cho maintenance
│   │   │       ├── hooks.js           # Custom hooks
│   │   │       └── utils.js           # Utility functions
│   │   │
│   │   ├── components/                # Reusable components
│   │   │   ├── Layout/
│   │   │   │   └── AppLayout.jsx      # Main layout với sidebar
│   │   │   ├── ProtectedRoute.jsx    # Route protection wrapper
│   │   │   ├── AdminRoute.jsx        # Admin-only route wrapper
│   │   │   └── ErrorBoundary.jsx     # Error boundary component
│   │   │
│   │   ├── store/                     # Zustand state management
│   │   │   └── authStore.js          # Authentication state store
│   │   │
│   │   ├── utils/                     # Utility functions
│   │   │   ├── api.js                 # Axios configuration & API helpers
│   │   │   └── reportLogo.js         # Report logo handling
│   │   │
│   │   ├── hooks/                     # Custom React hooks
│   │   │   └── useAutoLogout.js      # Auto logout on token expiry
│   │   │
│   │   ├── App.jsx                    # Main app component (routing)
│   │   ├── main.jsx                   # Entry point
│   │   └── index.css                  # Global styles
│   │
│   ├── public/                        # Static public assets
│   │   ├── favicon.ico                # Favicon
│   │   ├── vite.svg                   # Vite logo
│   │   └── img/                       # Public images
│   │
│   ├── assets/                        # Build assets
│   │   ├── css/                       # Compiled CSS
│   │   ├── js/                        # Compiled JS
│   │   └── img/                       # Images
│   │
│   ├── dist/                          # Production build output
│   ├── web/                           # Web build output
│   │
│   ├── package.json                   # Node.js dependencies
│   ├── package-lock.json              # Dependency lock file
│   ├── vite.config.js                 # Vite configuration
│   ├── Dockerfile                     # Frontend Docker image
│   ├── nginx.conf                     # Nginx config for production
│   ├── index.html                     # HTML entry point
│   │
│   └── *.md                           # Documentation
│       ├── HUONG_DAN_THEM_LOGO.md
│       └── HUONG_DAN_THEM_LOGO_VAO_REPORT.md
│
├── docs/                              # Project documentation
│   ├── HUONG_DAN_CAI_DAT_PYTHON.md           # Hướng dẫn cài Python
│   ├── HUONG_DAN_TRIEN_KHAI_WEB_UI.md       # Hướng dẫn triển khai Web UI
│   ├── HUONG_DAN_EXPORT_SQL_SEED.md          # Hướng dẫn export SQL seed
│   ├── SETUP_DOMAIN.md                        # Cấu hình domain
│   ├── SETUP_PUBLIC_DOMAINS.md                # Cấu hình public domains
│   ├── QUICK_DNS_SETUP.md                     # Quick DNS setup
│   ├── PRE_DEPLOY_CHECKLIST.md                # Checklist trước deploy
│   ├── DEPLOY_ALL_FIXES.md                    # Tổng hợp các fix deploy
│   ├── VERIFICATION_COMPLETE.md               # Xác minh hoàn tất
│   ├── BACKUP_REVIEW.md                       # Review backup
│   ├── KIEM_TRA_CONG_VIEC_DINH_KY.md         # Kiểm tra công việc định kỳ
│   ├── PHAN_TICH_GIA_TRI_PHAN_MEM_V1.md      # Phân tích giá trị phần mềm
│   ├── DE_XUAT_TINH_NANG_V2.md               # Đề xuất tính năng V2
│   ├── FIX_502_ERROR.md                       # Fix lỗi 502
│   ├── FIX_502_FRONTEND_ROUTING.md            # Fix routing frontend
│   ├── FIX_502_MEDIA_404_FAVICON.md           # Fix media 404
│   ├── FIX_502_CONSTRUCTION_WORK.md           # Fix construction work
│   ├── FIX_502_HUONG_DAN.md                   # Hướng dẫn fix 502
│   ├── FIX_504_TIMEOUT.md                     # Fix timeout 504
│   ├── FIX_VITE_SVG_404.md                    # Fix Vite SVG 404
│   └── DEPLOY_COMMAND.bat                     # Deploy command script
│
├── nginx/                             # Nginx configuration
│   └── default.conf                    # Nginx reverse proxy config
│
├── docker-compose.yml                  # Docker Compose configuration
│
├── *.bat                              # Windows batch scripts (root)
│   ├── start-dev.bat                  # Khởi động development environment
│   ├── start-backend.bat              # Khởi động backend riêng
│   ├── stop-dev.bat                   # Dừng development environment
│   ├── restart.bat                     # Restart containers
│   ├── migrate.bat                    # Chạy migrations
│   ├── migrate_local.bat               # Migrate local
│   ├── migrate_docker.bat             # Migrate trong Docker
│   ├── fix_before_deploy.bat          # Fix trước khi deploy
│   ├── fix_migration.bat               # Fix migrations
│   └── deploy_public_domains.bat      # Deploy public domains
│
├── *.ps1                              # PowerShell scripts
│   └── docker-build-fix.ps1           # Fix Docker build
│
├── *.py                               # Python utility scripts
│   ├── fix_critical.py                # Fix critical issues
│   ├── fix_indentation.py             # Fix indentation
│   └── fix_views.py                   # Fix views
│
├── README.md                           # File này - Tài liệu chính
├── README_FIXES.md                     # Tài liệu về các fixes
├── DEPLOY_NOW.md                       # Hướng dẫn deploy ngay
└── uploads/                            # Temporary uploads directory
```

---

## 🎨 Tính năng chính

### 1. Dashboard Tổng quan
- Thống kê tổng số công trình, thiết bị
- Bảo trì đang làm, sắp tới hạn, quá hạn
- Sự cố đang mở
- Thông báo real-time qua chuông thông báo

### 2. Quản lý Công trình
- Quản lý thông tin công trình (tên, địa chỉ, mã)
- Phân loại theo khu vực và danh mục
- Trạng thái hoạt động/ngừng hoạt động
- Dashboard chi tiết cho từng công trình

### 3. Quản lý Thiết bị
- Quản lý thiết bị theo công trình và hệ thống
- Thông tin: Model, Serial Number, Số lượng, Kích thước
- Tra cứu nhanh theo nhiều tiêu chí
- Thống kê theo danh mục

### 4. Bảo trì Định kỳ
- Lịch bảo trì với chu kỳ: 3/4/6 tháng
- Quản lý theo đợt (đợt 1, 2, 3...)
- Tự động tính ngày bảo trì tiếp theo
- Cảnh báo tới hạn và quá hạn
- Lịch sử bảo trì chi tiết

### 5. Quản lý Sự cố
- Ghi nhận sự cố với mô tả chi tiết
- Phân loại mức độ: Thấp, Trung bình, Cao, Khẩn cấp
- Phân công và chuyển giao xử lý
- Theo dõi trạng thái: Mở, Đang xử lý, Đã xử lý, Đã đóng

### 6. Quản lý Sửa chữa
- Ghi nhận sửa chữa thiết bị
- Quản lý bảo hành và chi phí
- Upload ảnh trước/sau sửa chữa
- Báo cáo kỹ thuật và đánh giá

### 7. Quản lý Công việc Thi công
- Tạo và quản lý công việc thi công
- Phân công nhân viên
- Theo dõi tiến độ và trạng thái

### 8. Điều phối Công việc
- Phân công công việc định kỳ (bảo trì)
- Phân công công việc đột xuất (sự cố)
- Quản lý nhật ký công việc

### 9. Báo cáo
- **Lịch công tác**: Xem và xuất lịch công tác theo nhiều tiêu chí
- Xuất Excel/PDF với header công ty
- Thống kê chi tiết theo thời gian, công trình, nhân viên

### 10. Quản lý Người dùng
- Phân quyền: Admin, Quản lý, Nhân viên
- Quản lý thông tin người dùng
- Backup và restore dữ liệu

---

## 📡 API Documentation

### Truy cập API Docs
- **Swagger UI**: http://localhost:8000/api/docs
- **ReDoc**: http://localhost:8000/api/redoc

### Các nhóm API chính

#### Authentication
- `POST /api/auth/login` - Đăng nhập
- `POST /api/auth/login-json` - Đăng nhập (JSON)
- `GET /api/auth/me` - Thông tin user hiện tại

#### Buildings (Công trình)
- `GET /api/buildings` - Danh sách công trình
- `POST /api/buildings` - Tạo công trình
- `GET /api/buildings/{id}` - Chi tiết công trình
- `PUT /api/buildings/{id}` - Cập nhật
- `DELETE /api/buildings/{id}` - Xóa
- `GET /api/buildings/{id}/dashboard` - Dashboard công trình

#### Equipment (Thiết bị)
- `GET /api/equipment` - Danh sách thiết bị
- `POST /api/equipment` - Tạo thiết bị
- `GET /api/equipment/{id}` - Chi tiết
- `PUT /api/equipment/{id}` - Cập nhật
- `DELETE /api/equipment/{id}` - Xóa

#### Maintenance (Bảo trì)
- `GET /api/maintenance/schedules` - Lịch bảo trì
- `POST /api/maintenance/schedules` - Tạo lịch
- `GET /api/maintenance/plans/from_schedules/` - Kế hoạch từ schedules
- `GET /api/maintenance/history/` - Lịch sử bảo trì
- `POST /api/maintenance/history/` - Tạo lịch sử

#### Incidents (Sự cố)
- `GET /api/incidents` - Danh sách sự cố
- `POST /api/incidents` - Tạo sự cố
- `PUT /api/incidents/{id}` - Cập nhật
- `POST /api/incidents/{id}/transfer` - Chuyển giao

#### Repairs (Sửa chữa)
- `GET /api/repairs` - Danh sách sửa chữa
- `POST /api/repairs` - Tạo sửa chữa
- `PUT /api/repairs/{id}` - Cập nhật
- `GET /api/repairs/export` - Xuất Excel

#### Personnel Tasks (Phân công)
- `GET /api/personnel/tasks` - Danh sách phân công
- `POST /api/personnel/tasks` - Tạo phân công
- `PUT /api/personnel/tasks/{id}` - Cập nhật

#### Reports (Báo cáo)
- `GET /api/reports/employee` - Báo cáo lịch công tác

Xem chi tiết tại: http://localhost:8000/api/docs

---

## 🔐 Phân quyền

### Roles

#### Admin
- Toàn quyền CRUD trên tất cả modules
- Quản lý người dùng và phân quyền
- Backup và restore dữ liệu
- Cấu hình hệ thống

#### Quản lý (Manager)
- Xem tất cả báo cáo và thống kê
- Phân công công việc
- Theo dõi tiến độ
- Quản lý sự cố và sửa chữa

#### Nhân viên kỹ thuật (Technician)
- Xem công việc được phân công
- Cập nhật trạng thái công việc
- Ghi nhận sự cố
- Cập nhật nhật ký bảo trì

---

## 🐛 Troubleshooting

### Lỗi kết nối Database

#### Kiểm tra MySQL container
```bash
docker-compose ps mysql
docker-compose logs mysql
```

#### Kiểm tra kết nối
```bash
docker exec -it maintenance_ops_mysql mysql -u root -proot123 -e "SHOW DATABASES;"
```

#### Giải pháp
- Đảm bảo MySQL container đã khởi động hoàn toàn
- Kiểm tra biến môi trường MYSQL_* trong docker-compose.yml
- Xem logs để tìm lỗi cụ thể

### Backend không start

#### Kiểm tra logs
```bash
docker-compose logs backend
```

#### Rebuild backend
```bash
docker-compose build backend
docker-compose up -d backend
```

#### Kiểm tra migrations
```bash
docker exec maintenance_ops_backend python manage.py showmigrations
```

### Frontend không load

#### Kiểm tra logs
```bash
docker-compose logs frontend
```

#### Rebuild frontend
```bash
docker-compose build frontend
docker-compose up -d frontend
```

#### Kiểm tra API connection
- Mở Developer Tools (F12)
- Kiểm tra Network tab
- Xem lỗi CORS hoặc 404

### Lỗi Port đã được sử dụng

#### Windows
```bash
# Tìm process đang dùng port
netstat -ano | findstr :8000
netstat -ano | findstr :3000
netstat -ano | findstr :3307

# Kill process (thay PID bằng process ID)
taskkill /PID <PID> /F
```

#### Linux/Mac
```bash
# Tìm và kill process
lsof -ti:8000 | xargs kill -9
lsof -ti:3000 | xargs kill -9
lsof -ti:3307 | xargs kill -9
```

### Reset toàn bộ hệ thống

⚠️ **CẢNH BÁO**: Thao tác này sẽ XÓA TẤT CẢ DỮ LIỆU!

```bash
# Dừng và xóa tất cả
docker-compose down -v

# Xóa images (optional)
docker-compose down --rmi all

# Xóa volumes
docker volume prune

# Khởi động lại từ đầu
docker-compose up -d
```

### Lỗi Permission (Linux/Mac)

```bash
# Fix permissions cho media folder
sudo chown -R $USER:$USER backend/media/
chmod -R 755 backend/media/
```

---

## 💾 Bảo trì và Backup

### Backup định kỳ

#### 1. Backup Database (MySQL)
```bash
# Tạo script backup tự động
# backup.sh (Linux/Mac) hoặc backup.bat (Windows)

# Backup database
docker exec maintenance_ops_mysql mysqldump -u root -proot123 maintenance_ops > backups/db_$(date +%Y%m%d_%H%M%S).sql

# Backup media files
tar -czf backups/media_$(date +%Y%m%d_%H%M%S).tar.gz backend/media/
```

#### 2. Sử dụng tính năng Backup trong hệ thống
- Đăng nhập với quyền Admin
- Vào menu: **Hệ thống > Backup**
- Click **Tạo Backup** để tạo backup tự động
- Download file backup về máy

#### 3. Restore từ Backup
- Vào menu: **Hệ thống > Backup**
- Upload file backup (.zip)
- Click **Restore** để khôi phục

### Maintenance Tasks

#### Hàng ngày
- [ ] Kiểm tra logs hệ thống
- [ ] Kiểm tra disk space
- [ ] Kiểm tra thông báo quá hạn

#### Hàng tuần
- [ ] Backup database
- [ ] Kiểm tra performance
- [ ] Review logs lỗi

#### Hàng tháng
- [ ] Backup toàn bộ (DB + Media)
- [ ] Update dependencies (nếu cần)
- [ ] Review và cleanup logs cũ

### Logs Management

#### Vị trí logs
- **Backend logs**: `backend/logs/django.log`
- **Docker logs**: `docker-compose logs`
- **Nginx logs**: (nếu có) `/var/log/nginx/`

#### Rotate logs
```bash
# Tự động rotate logs Django
# Cấu hình trong settings.py hoặc dùng logrotate
```

---

## 🔄 Cập nhật hệ thống

### Update code
```bash
# Pull code mới
git pull origin main

# Rebuild containers
docker-compose build
docker-compose up -d
```

### Update dependencies

#### Backend
```bash
cd backend
pip install -r requirements.txt --upgrade
```

#### Frontend
```bash
cd frontend
npm update
```

### Database migrations
```bash
# Tạo migrations mới
docker exec maintenance_ops_backend python manage.py makemigrations

# Áp dụng migrations
docker exec maintenance_ops_backend python manage.py migrate
```

---

## 📞 Hỗ trợ

### Thông tin liên hệ
- **Công ty**: Công Ty TNHH TV TM DV Gia Bảo
- **Hotline**: 028 6264 8569

### Báo lỗi
- Tạo issue trên repository
- Mô tả chi tiết lỗi và steps để reproduce
- Đính kèm logs nếu có

### Tài liệu bổ sung
- API Documentation: http://localhost:8000/api/docs
- Django Admin: http://localhost:8000/admin/

---

## 📝 Changelog

### Version 1.0.0
- ✅ Hệ thống quản lý bảo trì hoàn chỉnh
- ✅ Quản lý thiết bị và công trình
- ✅ Quản lý sự cố và sửa chữa
- ✅ Báo cáo và xuất file Excel/PDF
- ✅ Thông báo real-time
- ✅ Backup và restore tự động

---

## 📄 License

MIT License

---

**Maintenance Ops Platform** - Hệ thống quản lý bảo trì & dự án kỹ thuật chuyên nghiệp

*Phát triển bởi Công Ty TNHH TV TM DV Gia Bảo*
