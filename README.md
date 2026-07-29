# Maintenance Ops Platform

**Hệ thống quản lý bảo trì & dự án kỹ thuật**

Nền tảng nội bộ của **Công Ty TNHH TV TM DV Gia Bảo** — quản lý bảo trì công trình/thiết bị kỹ thuật, sự cố & sửa chữa, dự án thi công (WBS + Gantt), lịch công tác, nhân sự và vật tư kho.

---

## Mục lục

1. [Tổng quan](#tổng-quan)
2. [Yêu cầu hệ thống](#yêu-cầu-hệ-thống)
3. [Cài đặt và khởi động](#cài-đặt-và-khởi-động)
4. [Tính năng chính](#tính-năng-chính)
5. [Phân quyền](#phân-quyền)
6. [Cấu trúc dự án](#cấu-trúc-dự-án)
7. [API](#api)
8. [Vận hành](#vận-hành)
9. [Tài liệu liên quan](#tài-liệu-liên-quan)
10. [Troubleshooting](#troubleshooting)
11. [Changelog](#changelog)

---

## Tổng quan

### Mục tiêu

| Lĩnh vực | Nội dung |
|----------|----------|
| **Bảo trì** | Công trình, thiết bị kỹ thuật (camera, báo cháy, PCCC, access control…), kế hoạch theo chu kỳ, biên bản & lịch sử |
| **Sự cố & sửa chữa** | Ghi nhận, phân công, chuyển giao, ảnh trước/sau, doanh thu |
| **Dự án thi công** | Card grid, workspace WBS + Gantt, nghiệm thu, báo cáo PDF |
| **Điều phối & lịch công tác** | Phân công bảo trì / hạng mục nhỏ; lịch công tác đa nguồn; **thống kê phân công nhân sự** |
| **Nhân sự & vật tư** | Nhân viên, chấm công, nghỉ phép; kho thiết bị / xuất–nhập–điều chuyển |
| **Hệ thống** | Phân quyền theo module, backup lịch, nhật ký hoạt động |

### Kiến trúc

| Tầng | Công nghệ |
|------|-----------|
| **Backend** | Django **4.2.13** + Django REST Framework 3.14, JWT (simplejwt), Gunicorn, WhiteNoise |
| **Database** | MySQL 8.0 (production / Docker) · SQLite (portable / test) |
| **Cache** | Redis 7 (tùy chọn; `REDIS_URL`) — cache kế hoạch bảo trì |
| **Frontend** | React 18 + Vite 5 + Ant Design 5 + Zustand + React Router 6 |
| **Hạ tầng** | Docker Compose (MySQL, Redis, backend, frontend/nginx, backup-cron, plan-cache-warmer, reverse proxy) |

> **Lưu ý:** Trợ lý AI / Ollama đã được gỡ khỏi luồng sản phẩm. Tài liệu `docs/AI_*`, `docs/OLLAMA_*` chỉ còn tính lịch sử.

---

## Yêu cầu hệ thống

### Docker (khuyến nghị)

- Windows 10/11, Linux hoặc macOS
- Docker Desktop ≥ 20.10
- RAM ≥ 4 GB (khuyến nghị 8 GB)
- ≥ 10 GB ổ trống

### Portable (không Docker)

- Python ≥ 3.10 (khuyến nghị 3.12)
- Node.js ≥ 18
- RAM ≥ 2 GB  
- Xem [docs/HUONG_DAN_CAI_DAT_PYTHON.md](./docs/HUONG_DAN_CAI_DAT_PYTHON.md)

---

## Cài đặt và khởi động

### 1. Docker Compose (khuyến nghị)

```bash
git clone <repository-url>
cd Maintenance-ops

# Windows
start-dev.bat

# Linux / macOS
docker-compose up -d
```

Stack sẽ tự: chờ MySQL/Redis → migrate → seed/`ensure_default_admin` → collectstatic → Gunicorn → build frontend.

| Dịch vụ | URL / cổng |
|---------|------------|
| Frontend | http://localhost:3000 |
| Nginx reverse proxy | http://localhost:3001 |
| Backend API | http://localhost:8000/api/ |
| Health check | http://localhost:8000/api/health/ |
| Django Admin | http://localhost:8000/admin/ |
| MySQL (host) | `localhost:3307` |
| Redis (host) | `localhost:6379` |

```bash
docker-compose ps
docker-compose logs -f backend
```

### 2. Portable / dev trên host

```bash
# Backend
cd backend
copy .env.example .env          # Windows
# chỉnh USE_SQLITE=true hoặc MYSQL_* / REDIS_URL
pip install -r requirements.txt
# migrations + runserver (xem *.bat: migrate_sqlite.bat, runserver_sqlite.bat)

# Frontend
cd frontend
copy .env.example .env
npm install
npm run dev                     # thường http://localhost:5173
```

`frontend/.env`:

```env
VITE_API_URL=http://localhost:8000/api
```

### Tài khoản mặc định

Mật khẩu lấy từ biến môi trường (xem `backend/.env.example`):

| Vai trò | Username | Mật khẩu mặc định |
|---------|----------|-------------------|
| Admin | `admin` | `Admin123` (`DEFAULT_ADMIN_PASSWORD`) |
| Manager | `manager` | `manager123` |
| Technician | `tech1` (seed) | `tech123` |

**Đổi mật khẩu ngay trên môi trường production.**

### Triển khai mạng LAN / domain

- Web UI từ máy khác: [docs/HUONG_DAN_TRIEN_KHAI_WEB_UI.md](./docs/HUONG_DAN_TRIEN_KHAI_WEB_UI.md)
- Domain công khai: [docs/SETUP_PUBLIC_DOMAINS.md](./docs/SETUP_PUBLIC_DOMAINS.md)  
  (`baotri.giabaosecurity.vn`, `maintenance-ops.dlez.cloud`)
- Checklist trước deploy: [docs/PRE_DEPLOY_CHECKLIST.md](./docs/PRE_DEPLOY_CHECKLIST.md)

---

## Tính năng chính

Menu theo `frontend/src/utils/navigationConfig.js`.

### Dashboard

KPI công trình / thiết bị / bảo trì / sự cố, lịch hôm nay, chuông thông báo (`/api/bell-feed/`), tìm kiếm nhanh.

### Quản lý công trình

| Mục | Đường dẫn | Mô tả |
|-----|-----------|--------|
| Tổng quan | `/construction-mgmt/overview` | Tổng hợp công trình / dự án |
| **Dự án** | `/projects` | Card grid, workspace **WBS + Gantt**, phase/hạng mục/task, phân công, baseline, critical path, nghiệm thu, file, báo cáo PDF đầy đủ |
| Hạng mục nhỏ | `/assignments/construction` | Công việc thi công ngắn, phân công & nhật ký ngày |

Trạng thái dự án: Lập kế hoạch → Đang thực hiện → Chờ nghiệm thu → Đã nghiệm thu / Đã đóng / Đã hủy.

### Quản lý bảo trì

| Mục | Đường dẫn |
|-----|-----------|
| Tổng quan | `/maintenance/overview` |
| Công trình bảo trì | `/buildings/list` |
| Thiết bị bảo trì | `/equipment` |
| Kế hoạch bảo trì | `/maintenance/projects` |
| Biên bản bảo trì | `/maintenance/reports` |
| Lịch sử bảo trì | `/maintenance/history` |
| Công trình bảo hành | `/maintenance/warranty-projects` |

Chu kỳ 3/4/6 tháng, đợt kế hoạch, cảnh báo tới hạn/quá hạn; cache Redis + service `plan-cache-warmer`.

### Bảo trì & sửa chữa

| Mục | Đường dẫn |
|-----|-----------|
| Tổng quan | `/incidents-repairs/overview` |
| Điều phối bảo trì | `/assignments/add` |
| Sự cố | `/incidents` |
| Sửa chữa | `/repairs` |
| Doanh thu | `/repairs?tab=revenue` |

Sự cố: mức độ, trạng thái, chuyển giao. Sửa chữa: bảo hành, chi phí, ảnh trước/sau.

### Quản lý nhân sự

| Mục | Đường dẫn |
|-----|-----------|
| Tổng quan | `/hr/overview` |
| Nhân viên | `/hr?tab=employees` |
| Chấm công | `/hr/attendance` |
| **Lịch công tác** | `/reports/employee` |

**Lịch công tác** gom dữ liệu từ bảo trì, sự cố, sửa chữa, hạng mục nhỏ và dự án. Chế độ xem:

- **Thẻ** / **Danh sách** — lịch theo ngày & nhân sự  
- **Thống kê** — **Thống kê phân công nhân sự** (module mới)

#### Thống kê phân công nhân sự

Nằm trong **Lịch Công Tác → Thống kê**:

- Tab phòng ban: **Kỹ thuật** / **Đội ngoài**
- Nguồn công việc: Dự án, Hạng mục nhỏ, Sửa chữa, Sự cố, Bảo trì
- Vai trò: Người phụ trách / Nhân sự thực hiện
- Metric: tổng lượt công việc, số người phụ trách, nhân sự thực hiện, số site/công trình
- Drawer chi tiết phân công + timeline làm việc; hỗ trợ xuất báo cáo

API:

- `GET /api/work-schedule/staff-assignment-stats/`
- `GET /api/work-schedule/staff-assignment-stats/details/`

### Quản lý vật tư

`/materials` — danh mục tài sản thiết bị, xuất/nhập/điều chuyển kho.

### Hệ thống (admin)

- Quản trị viên & ma trận quyền theo module (`/users`)
- Backup thủ công + lịch (`/backup`) — kèm service `backup-cron`
- Nhật ký hệ thống / hoạt động / đăng nhập (`/log`)

---

## Phân quyền

Ma trận `view | create | edit | delete` theo module (frontend `NAVIGATION_TREE` ↔ backend `MODULE_ACTIONS`).

| Role code | Ghi chú |
|-----------|---------|
| `admin` | Toàn quyền, quản trị user/backup/log |
| `manager` | Quản lý vận hành, báo cáo, phân công |
| `project_manager` | Tập trung module công trình / dự án (và hạng mục nhỏ) |
| `sale` | Xem + tạo/sửa dự án |
| `office` | Chủ yếu xem; không vào HR/hệ thống admin |
| `warehouse_keeper` | Dashboard + CRUD vật tư (mặc định vào `/materials`) |
| `technician` | **Không dùng Web UI** (`NO_UI_ROLES`) |

Quyền có thể tinh chỉnh trên từng user/role qua JSON permissions.

---

## Cấu trúc dự án

```
Maintenance-ops/
├── backend/                 # Django API
│   ├── app/                 # Models, ViewSets, services, migrations, management commands
│   │   ├── services/        # Business logic (project, HR, warehouse, staff_assignment_stats, …)
│   │   └── management/commands/
│   ├── maintenance_ops/     # settings.py, settings_portable.py, urls, wsgi
│   ├── media/               # Backup, biên bản, ảnh sửa chữa, …
│   ├── logs/
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .env.example
├── frontend/                # React + Vite SPA
│   └── src/
│       ├── pages/           # dashboard, projects, Maintenance*, assignments, hr,
│       │                    # workSchedule/staffAssignmentStats, materials, …
│       ├── components/      # Layout, PermissionRoute, …
│       ├── utils/           # api, navigationConfig, listReportKit, …
│       └── store/           # authStore (Zustand)
├── docs/                    # Hướng dẫn cài đặt, deploy, PM, fix ops
├── nginx/                   # Reverse proxy (default.conf)
├── scripts/                 # Deploy VPS, watchdog, helpers
├── docker-compose.yml
├── start-dev.bat / stop-dev.bat / restart.bat
├── README.md
├── README_FIXES.md
└── DEPLOY_NOW.md
```

---

## API

Prefix: `/api/`. Không còn Swagger UI tích hợp; dùng Django Admin, browsable API (khi DEBUG) hoặc danh sách dưới đây.

### Auth & hệ thống

| Method | Path | Mô tả |
|--------|------|--------|
| POST | `/api/auth/login/` | Đăng nhập JWT |
| POST | `/api/auth/refresh/` | Refresh token |
| GET | `/api/users/me/` | User hiện tại |
| GET | `/api/health/` | Health check |
| GET | `/api/health/deep/` | Health sâu (DB/cache) |
| GET | `/api/dashboard/` · `/dashboard/home/` · `/dashboard/schedule-today/` | Dashboard |
| GET | `/api/bell-feed/` | Chuông thông báo |

### Tài nguyên chính (DRF router)

- `buildings/`, `equipment/`, `system-types/`, `organizations/`
- `maintenance/schedules|cycles|plans|plan-items|history|reports|logs/`
- `incidents/`, `repairs/`
- `projects/` + `project-phases|items|tasks|…|acceptances/` · `GET …/full-report/`
- `personnel/assignments|tasks|work-logs/`, `construction-works/`
- `warranty-projects/`, `reports/`
- `roles/`, `departments/`, `users/`
- `backups/`, `backup-schedules/`, `login-history/`, `system-logs/`, `activity-logs/`

### Nhân sự · Vật tư · Lịch công tác

- `hr/overview/`, `hr/timesheets/`, `hr/leave-requests/`, `hr/overtime/`, `hr/holidays/`, `hr/leave-balances/`, `hr/kpis/`
- `equipment-asset-categories/`, `equipment-assets/`, `equipment-movements/`
- `work-schedule/settings/`, `work-schedule/project-entries/`
- `work-schedule/staff-assignment-stats/` · `…/details/`

Media: `/media/…` · Admin: `/admin/`.

---

## Vận hành

### Docker thường dùng

```bash
docker-compose logs -f              # tất cả
docker-compose logs -f backend
docker-compose stop                 # giữ data
docker-compose down                 # xóa container, giữ volume
docker-compose down -v              # XÓA DATA
docker-compose up -d --build        # rebuild + start
docker-compose restart backend
```

### Backup

**Trong app (Admin):** Hệ thống → Backup — tạo/tải/restore `.zip`; lịch chạy qua `backup-cron`.

**MySQL thủ công:**

```bash
docker exec maintenance_ops_mysql mysqldump -u root -proot123 maintenance_ops > backup.sql
docker exec -i maintenance_ops_mysql mysql -u root -proot123 maintenance_ops < backup.sql
```

Export SQL seed: [docs/HUONG_DAN_EXPORT_SQL_SEED.md](./docs/HUONG_DAN_EXPORT_SQL_SEED.md)  
(`export_sql_seed` management command / `backend/export_sql_seed.bat`)

### Migrations

```bash
docker exec -it maintenance_ops_backend python manage.py makemigrations
docker exec -it maintenance_ops_backend python manage.py migrate
```

### Biến môi trường chính

**Backend** (`backend/.env` từ `.env.example`):

```env
SECRET_KEY=...
DJANGO_DEBUG=true
USE_SQLITE=false
MYSQL_HOST=localhost
MYSQL_PORT=3307
MYSQL_DATABASE=maintenance_ops
MYSQL_ROOT_PASSWORD=root123
REDIS_URL=redis://localhost:6379/1
DEFAULT_ADMIN_PASSWORD=Admin123
```

**Frontend:**

```env
VITE_API_URL=http://localhost:8000/api
```

### Cập nhật code

```bash
git pull
docker-compose build
docker-compose up -d
# migrate chạy trong entrypoint backend; kiểm tra:
docker exec maintenance_ops_backend python manage.py migrate --noinput
```

---

## Tài liệu liên quan

| Tài liệu | Nội dung |
|----------|----------|
| [docs/HUONG_DAN_CAI_DAT_PYTHON.md](./docs/HUONG_DAN_CAI_DAT_PYTHON.md) | Cài Python / portable |
| [docs/HUONG_DAN_TRIEN_KHAI_WEB_UI.md](./docs/HUONG_DAN_TRIEN_KHAI_WEB_UI.md) | Triển khai Web UI LAN |
| [docs/HUONG_DAN_EXPORT_SQL_SEED.md](./docs/HUONG_DAN_EXPORT_SQL_SEED.md) | Export/import SQL seed |
| [docs/SETUP_PUBLIC_DOMAINS.md](./docs/SETUP_PUBLIC_DOMAINS.md) | Domain công khai |
| [docs/PRE_DEPLOY_CHECKLIST.md](./docs/PRE_DEPLOY_CHECKLIST.md) | Checklist deploy |
| [docs/BAO_CAO_QUAN_LY_DU_AN.md](./docs/BAO_CAO_QUAN_LY_DU_AN.md) | Module dự án (WBS/Gantt) |
| [docs/PM_IMPLEMENTATION_PLAN.md](./docs/PM_IMPLEMENTATION_PLAN.md) | Kế hoạch PM |
| [docs/PHAN_TICH_GIA_TRI_PHAN_MEM_V1.md](./docs/PHAN_TICH_GIA_TRI_PHAN_MEM_V1.md) | Phân tích giá trị V1 |
| [docs/DE_XUAT_TINH_NANG_V2.md](./docs/DE_XUAT_TINH_NANG_V2.md) | Roadmap V2 |
| [docs/BACKUP_REVIEW.md](./docs/BACKUP_REVIEW.md) | Review backup |
| [README_FIXES.md](./README_FIXES.md) | Tổng hợp fix 502/404 & domain |
| [frontend/HUONG_DAN_THEM_LOGO.md](./frontend/HUONG_DAN_THEM_LOGO.md) | Logo UI / báo cáo |
| [DEPLOY_NOW.md](./DEPLOY_NOW.md) | Deploy nhanh |

---

## Troubleshooting

### MySQL không sẵn sàng

```bash
docker-compose ps mysql
docker-compose logs mysql
docker exec -it maintenance_ops_mysql mysql -u root -proot123 -e "SHOW DATABASES;"
```

### Backend lỗi / không healthy

```bash
docker-compose logs backend
curl http://localhost:8000/api/health/
docker-compose build backend && docker-compose up -d backend
```

### Frontend / proxy 502

Xem [README_FIXES.md](./README_FIXES.md) và các `docs/FIX_502_*.md`. Thường liên quan timeout nginx hoặc backend chưa healthy.

### Port đang bị chiếm (Windows)

```bash
netstat -ano | findstr :8000
netstat -ano | findstr :3000
netstat -ano | findstr :3307
taskkill /PID <PID> /F
```

### Reset sạch (xóa toàn bộ data)

```bash
docker-compose down -v
docker-compose up -d
```

---

## Changelog

### Version 1.1 (cập nhật gần đây)

- Module **Dự án**: workspace WBS + Gantt, báo cáo PDF, phân quyền `project_manager` / `sale`
- **Quản lý nhân sự**: chấm công, nghỉ phép, overtime
- **Quản lý vật tư** kho thiết bị
- **Lịch công tác** đa nguồn; chế độ **Thống kê phân công nhân sự** (API `work-schedule/staff-assignment-stats`)
- Redis cache kế hoạch bảo trì + `plan-cache-warmer`
- Backup theo lịch (`backup-cron`), health checks, Gunicorn production
- Gỡ AI chat / Ollama khỏi stack chạy thật
- Sửa lỗi ops (502/404, media, routing) — xem `README_FIXES.md`

### Version 1.0

- Bảo trì công trình & thiết bị, sự cố, sửa chữa
- Điều phối phân công, báo cáo Excel/PDF
- Backup/restore, phân quyền cơ bản

---

## Hỗ trợ

- **Công ty:** Công Ty TNHH TV TM DV Gia Bảo  
- **Hotline:** 028 6264 8569  
- Báo lỗi: tạo issue trên repository kèm bước tái hiện và log (`backend/logs/django.log`, `docker-compose logs`)

---

**Maintenance Ops Platform** — quản lý bảo trì & dự án kỹ thuật  

*Phát triển bởi Công Ty TNHH TV TM DV Gia Bảo*
