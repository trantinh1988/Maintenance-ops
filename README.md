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
- **API**: REST JSON dưới tiền tố `/api/` (không cấu hình Swagger/OpenAPI tích hợp; có thể dùng Postman hoặc Browsable API của DRF khi bật DEBUG)

#### Frontend
- **Framework**: React 18 + Vite 5
- **UI Library**: Ant Design 5
- **State Management**: Zustand
- **Routing**: React Router v6
- **HTTP Client**: Axios

#### Infrastructure
- **Containerization**: Docker + Docker Compose
- **Database**: MySQL 8.0 với UTF8MB4
- **Cache**: Redis (trong Compose) qua `REDIS_URL` — nếu không có biến này thì Django dùng `LocMemCache`
- **Reverse proxy**: Nginx (`nginx/default.conf`) — `/` → frontend, `/api/` → Django, `/task-api/` → Task service (FastAPI), `/media/` và `/static/` → backend
- **Task microservice**: FastAPI + SQLite + Redis/RQ + worker Telegram — tích hợp Django chỉ qua HTTP (`TASK_SERVICE_BASE_URL`), không dùng chung DB
- **Portable Version**: Hỗ trợ chạy không cần Docker (SQLite)

#### Luồng vận hành tổng quát (Docker Compose)

1. **Khởi động**: `docker-compose` dựng **MySQL** → **Redis** → **task-backend** (FastAPI) + **task-worker** (RQ) → **backend** Django → **frontend** → **nginx** (cổng host thường dùng **3001**).
2. **Trình duyệt**: người dùng mở giao diện React; đăng nhập nhận JWT; mọi thao tác nghiệp vụ gọi `axios` tới `/api/...` (hoặc `http://localhost:8000/api` khi dev không qua proxy).
3. **Django**: `app.urls` đăng ký ViewSet/route (công trình, thiết bị, bảo trì, sự cố, sửa chữa, backup, …); quyền qua `permissions.py` + JWT.
4. **File upload**: lưu theo `MEDIA_ROOT`; phục vụ qua `/media/...` (nginx chuyển tiếp tới backend).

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
├── backend/                         # Django REST API
│   ├── app/                         # App chính
│   │   ├── management/commands/     # Lệnh Django tùy chỉnh
│   │   │   ├── add_organization.py
│   │   │   ├── apply_repair_migration.py
│   │   │   ├── clear_execution_plan_tasks.py
│   │   │   ├── create_cycles_table.py
│   │   │   ├── export_sql_seed.py
│   │   │   ├── init_db.py
│   │   │   ├── reset_password.py
│   │   │   ├── restore_data.py
│   │   │   └── run_scheduled_backups.py
│   │   ├── migrations/              # Migration CSDL
│   │   ├── services/              # Tầng dịch vụ (vd. user_service)
│   │   ├── models.py
│   │   ├── views.py
│   │   ├── serializers.py
│   │   ├── urls.py
│   │   ├── permissions.py
│   │   ├── auth_views.py            # Đăng nhập / xác thực
│   │   ├── backup_views.py
│   │   ├── backup_schedule_views.py
│   │   ├── admin.py
│   │   ├── config.py
│   │   ├── constants.py
│   │   └── apps.py
│   ├── management/commands/         # Lệnh cấp project (vd. check_db_structure)
│   ├── maintenance_ops/             # Cấu hình Django
│   │   ├── settings.py              # Môi trường chính (MySQL)
│   │   ├── settings_portable.py     # Chạy portable (SQLite)
│   │   ├── urls.py
│   │   └── wsgi.py
│   ├── manage.py
│   ├── requirements.txt
│   ├── Dockerfile
│   ├── .dockerignore
│   └── *.bat, *.ps1, setup.bat …    # Cài đặt, migrate, chạy SQLite/MySQL, export seed
│
├── frontend/                        # React + Vite
│   ├── src/
│   │   ├── components/
│   │   │   ├── Layout/AppLayout.jsx
│   │   │   ├── AdminRoute.jsx
│   │   │   ├── ProtectedRoute.jsx
│   │   │   └── ErrorBoundary.jsx
│   │   ├── pages/
│   │   │   ├── Maintenance/         # constants.js, hooks.js, utils.js
│   │   │   ├── AdminUsers.jsx
│   │   │   ├── Assignments.jsx
│   │   │   ├── Backup.jsx
│   │   │   ├── BuildingDashboard.jsx
│   │   │   ├── Buildings.jsx
│   │   │   ├── ConstructionWork.jsx
│   │   │   ├── Dashboard.jsx
│   │   │   ├── EmployeeUsers.jsx
│   │   │   ├── Equipment.jsx
│   │   │   ├── Incidents.jsx
│   │   │   ├── Login.jsx
│   │   │   ├── Maintenance.jsx
│   │   │   ├── MaintenanceExecution.jsx
│   │   │   ├── MaintenanceHistory.jsx
│   │   │   ├── MaintenancePlan.jsx
│   │   │   ├── MaintenanceReports.jsx
│   │   │   ├── Personnel.jsx
│   │   │   ├── Permissions.jsx
│   │   │   ├── Repairs.jsx
│   │   │   ├── RepairRevenue.jsx
│   │   │   ├── Reports.jsx
│   │   │   ├── SystemDetails.jsx
│   │   │   ├── Users.jsx
│   │   │   ├── WarrantyProjects.jsx
│   │   │   └── WorkSchedule.jsx
│   │   ├── hooks/useAutoLogout.js
│   │   ├── store/authStore.js
│   │   ├── utils/                   # api.js, reportLogo.js
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── assets/                      # css/, js/ tĩnh (style, api.js, …)
│   ├── public/                      # favicon, vite.svg
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.js
│   ├── nginx.conf
│   ├── Dockerfile
│   └── .dockerignore
│
├── docs/                            # Hướng dẫn triển khai, xử lý lỗi 502/504, checklist…
├── nginx/                           # Cấu hình proxy (default.conf)
├── uploads/                         # Thư mục upload khi chạy (media)
├── docker-compose.yml
├── start-dev.bat                    # Khởi động môi trường dev
├── start-backend.bat
├── stop-dev.bat
├── migrate_docker.bat, migrate_local.bat, migrate.bat …
├── deploy_public_domains.bat, docker-build-fix.ps1 …
└── README.md                        # File này (và các .md/.bat hỗ trợ khác ở thư mục gốc)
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

## Task microservice & Telegram (production)

### Biến môi trường (Docker Compose)

| Biến | Mô tả |
|------|--------|
| `TASK_API_KEY` | Khóa chung: Django gửi `X-API-Key` khi tạo task; Task API yêu cầu cho `POST /tasks`. |
| `SECRET_KEY` | Phải **trùng** giữa Django và Task service để frontend gọi `GET/PATCH /tasks` bằng JWT. |
| `TASK_SYNC_WEBHOOK_SECRET` | Bảo vệ webhook đồng bộ ngược: `POST /api/integrations/task-webhook/`. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Worker gửi thông báo (queue, có retry). |
| `TASK_WORKER_INTERNAL_SECRET` | Bí mật nội bộ: worker gọi Django lấy cấu hình lịch; trùng giá trị trên **backend** và **task-worker**. |
| `DJANGO_INTERNAL_BASE_URL` | (Worker) Mặc định `http://backend:8000/api` — không cần đổi trong Compose. |

### Luồng

1. Tạo **Kế hoạch bảo trì** / **Sự cố** / **Sửa chữa** trong Django → sau khi lưu DB, `create_task_from_event()` gọi Task API (timeout 3s, retry; lỗi chỉ log).
2. Task API lưu SQLite và **enqueue** job Redis — **không** gọi Telegram trong request.
3. **task-worker** xử lý job, gửi Telegram; RQ retry tối đa 3 lần (30s / 120s / 300s). Sau **4 lần thử** (lần đầu + 3 retry), bản ghi vào **DLQ** (`failed_notifications`), không crash worker.

### Giao diện

Menu **Task công việc** → danh sách task, DLQ (đánh dấu đã xử lý), cập nhật trạng thái, trang health. **Dashboard** cảnh báo nếu có DLQ chưa xử lý (gọi Task API fail-soft — không làm hỏng Dashboard).

**Hệ thống (admin)** → **Lịch Task & Telegram**: bật/tắt nhắc trước hạn (số giờ), giờ gửi báo cáo tóm tắt hằng ngày, múi giờ; nút **Test Telegram** gọi `POST /telegram/test` qua backend. Worker đọc cấu hình từ `GET /api/internal/task-scheduler-config/` (header `X-Task-Worker-Secret` = `TASK_WORKER_INTERNAL_SECRET`).

### Đã bổ sung (an toàn, không đổi logic Django core)

| Tính năng | Mô tả |
|-----------|--------|
| **Idempotency** | Trùng `(source, task_type, source_id)` → trả task hiện có `200`; tùy chọn header `Idempotency-Key` (lưu bảng `idempotency_keys`). |
| **Tên hiển thị Telegram** | Django gửi thêm `assignee_display`, `building_display` khi tạo task — Task service không gọi ngược API. |
| **DLQ** | Bảng `failed_notifications`; API `GET /dlq/summary`, `PATCH /dlq/{id}/resolve`. |
| **Metrics** | `GET /metrics` (Prometheus text); counter lưu trên **Redis** (API + worker cùng đọc). |

### Dev local (không Docker)

- Django: `8000`, Task API: `uvicorn app.main:app --port 8080` trong `task-service/`, Redis local.
- Vite đã proxy `/task-api` → `http://localhost:8080`.

### Gợi ý tiếp theo (tùy chọn)

- Histogram latency Telegram (Prometheus), Grafana dashboard.
- Nút “Gửi lại Telegram” trên UI (enqueue lại job, reset `telegram_try_count` có kiểm soát).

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
