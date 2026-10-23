# Maintenance Ops Platform

[![CI](https://github.com/trantinh1988/Maintenance-ops/actions/workflows/ci.yml/badge.svg)](https://github.com/trantinh1988/Maintenance-ops/actions/workflows/ci.yml)

**Hệ thống quản lý bảo trì & dự án kỹ thuật**

Nền tảng nội bộ của **Công Ty TNHH TV TM DV Gia Bảo** — quản lý bảo trì công trình/thiết bị kỹ thuật, sự cố & sửa chữa, dự án thi công (WBS + Gantt), lịch công tác, nhân sự, vật tư kho và tài nguyên kỹ thuật.

Giao diện web là SPA React. Cây menu sidebar là nguồn sự thật: `frontend/src/utils/navigationConfig.js` (`NAVIGATION_TREE`). Mỗi mục lá có module quyền riêng, đồng bộ với ma trận **Phân quyền chi tiết** và `MODULE_ACTIONS` ở backend.

---

## Mục lục

1. [Tổng quan](#tổng-quan)
2. [Yêu cầu hệ thống](#yêu-cầu-hệ-thống)
3. [Cài đặt và khởi động](#cài-đặt-và-khởi-động)
4. [Cấu trúc giao diện](#cấu-trúc-giao-diện)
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
| **Bảng công việc** | Việc đang giữ theo tuần, gom theo công trình; việc đã xong / đã bàn giao theo nguồn |
| **Công trình** | Tổng quan, dự án WBS + Gantt, hạng mục nhỏ |
| **Bảo trì** | Công trình, thiết bị, kế hoạch theo chu kỳ, biên bản, lịch sử |
| **Bảo hành** | Công trình bảo hành (menu cấp một, tách khỏi nhóm bảo trì) |
| **Sự cố & sửa chữa** | Ghi nhận, phân công, chuyển giao, ảnh, doanh thu (tab trong Sửa chữa) |
| **Nhân sự** | Nhân viên, chấm công, lịch công tác và thống kê phân công |
| **Vật tư** | Danh mục tài sản, phiếu mượn/trả, cảnh báo quá hạn |
| **Tài nguyên** | Tài liệu vận hành, tài liệu hệ thống, tài liệu theo công trình, cấu hình thiết bị, công cụ tính |
| **Hệ thống** | Người dùng & vai trò, backup, nhật ký, cấu hình máy chủ và tác vụ nền, bot Telegram (gửi việc + cảnh báo hệ thống) |

### Kiến trúc

| Tầng | Công nghệ |
|------|-----------|
| **Backend** | Django **4.2.13** + Django REST Framework 3.14, JWT (simplejwt), Gunicorn, WhiteNoise |
| **Database** | MySQL 8.0 (production / Docker) · SQLite (portable / test) |
| **Cache** | Redis 7 (tùy chọn; `REDIS_URL`) — cache kế hoạch bảo trì |
| **Frontend** | React 18 + Vite 5 + Ant Design 5 + Zustand + React Router 6 |
| **Hạ tầng** | Docker Compose (MySQL, Redis, backend, frontend/nginx, backup-cron, plan-cache-warmer, reverse proxy) |

> **Lưu ý:** Trợ lý AI / Ollama đã được gỡ khỏi luồng sản phẩm. Tài liệu `docs/AI_*`, `docs/OLLAMA_*` chỉ còn tính lịch sử. Ô tìm kiếm trên header là **Bot Search** (chỉ mục nội bộ + tìm trực tiếp), không gọi mô hình ngoài.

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

**Đổi mật khẩu ngay trên môi trường production.** Kỹ thuật viên (`technician`) không vào Web UI.

### Triển khai mạng LAN / domain

- Web UI từ máy khác: [docs/HUONG_DAN_TRIEN_KHAI_WEB_UI.md](./docs/HUONG_DAN_TRIEN_KHAI_WEB_UI.md)
- Domain công khai: [docs/SETUP_PUBLIC_DOMAINS.md](./docs/SETUP_PUBLIC_DOMAINS.md)
  (`baotri.giabaosecurity.vn`, `maintenance-ops.dlez.cloud`)
- Checklist trước deploy: [docs/PRE_DEPLOY_CHECKLIST.md](./docs/PRE_DEPLOY_CHECKLIST.md)

---

## Cấu trúc giao diện

Tiêu đề ứng dụng: **Bảo trì & Dự án - GBC**. Logo sidebar thu gọn hiển thị **GBC**; dòng **Giabaocompany** mở `https://giabaosecurity.vn`.

### Khung ứng dụng

Sau đăng nhập, mọi trang nằm trong `AppLayout`:

| Vùng | Hành vi |
|------|---------|
| **Sidebar (desktop)** | Menu tối, thu gọn được. Nhóm đang mở theo đường dẫn hiện tại. |
| **Drawer (mobile, &lt; 768px)** | Nút hamburger mở menu trái; hiện tên và vai trò. |
| **Lối tắt mobile** | Hàng chip dưới header: Dashboard, Sự cố, Sửa chữa, Bảo trì (`/maintenance/projects`), Công trình, Lịch CT, Thiết bị — tối đa 6 mục user được xem. Ẩn trên workspace dự án và trang hạng mục nhỏ. |
| **Header** | Tiêu đề trang (gradient), chuông thông báo, Bot Search, menu tài khoản. |
| **Nút tạo nhanh (FAB)** | Desktop: **Sự cố mới**, **Sửa chữa**, **Bảo trì**. Chỉ hiện khi có quyền `create` tương ứng và ô tìm kiếm đang đóng. Điều hướng `?create=1` để mở form. |
| **Phiên** | F5 giữ đăng nhập. Đóng tab kết thúc phiên trình duyệt. Backend hết hạn JWT sau 8 giờ. Tự đăng xuất khi không hoạt động. |

**Chuông** nhóm sự kiện: cập nhật công việc, sự cố mới, sửa chữa mới, dự án mới, hạng mục nhỏ mới (`GET /api/bell-feed/`).

**Bot Search** tìm dự án, hạng mục nhỏ, sự cố, sửa chữa, lịch công tác, lịch sử bảo trì. Chỉ mục lưu cục bộ (IndexedDB), làm mới định kỳ; có tìm trực tiếp qua `GET /api/search/`.

**Tài khoản** (avatar): Thông tin cá nhân, Đăng xuất.

### Cây menu

Thứ tự sidebar hiện tại. Mục đánh dấu *ẩn* vẫn có route và module quyền, không hiện trên menu.

```
Dashboard                                          /
Bảng công việc                                     /tasks

Quản lý công trình
  Tổng quan                                        /construction-mgmt/overview
  Dự án                                            /projects
  Hạng mục nhỏ                                     /assignments/construction

Quản lý bảo trì
  Tổng quan                                        /maintenance/overview
  Công Trình Bảo Trì                               /buildings/list
  Thiết bị bảo trì                                 /equipment
  Kế hoạch bảo trì                                 /maintenance/projects
  Biên bản bảo trì                                 /maintenance/reports
  Lịch Sử Bảo Trì                                  /maintenance/history

Công Trình Bảo Hành                                /maintenance/warranty-projects

Bảo trì & Sửa chữa
  Tổng quan                                        /incidents-repairs/overview
  Bảo trì                                          /assignments/add
  Sự cố                                            /incidents
  Sửa chữa                                         /repairs
  Doanh thu *ẩn — tab trong Sửa chữa*              /repairs?tab=revenue

Quản lý Nhân sự          (admin / vai trò được cấp)
  Tổng quan                                        /hr/overview
  Nhân viên                                        /hr?tab=employees
  Chấm Công                                        /hr/attendance
  Lịch Công Tác                                    /reports/employee
  KPI *ẩn, chờ phát triển*                         /hr/kpi

Quản lý vật tư                                     /materials

Tài Nguyên
  Hướng dẫn vận hành                               /resources/operation
  Tài liệu hệ thống                                /resources/system-info
  Tài liệu theo công trình                         /resources/technical
  Quản lý cấu hình hệ thống                        /resources/system-config
  Công cụ                                          /resources/tools

Hệ thống                 (admin)
  Quản trị viên                                    /users
  Backup                                           /backup
  Log                                              /log
  Cấu hình máy chủ                                 /system/host
  Telegram                                         /system/telegram
```

Workspace dự án nằm ở `/projects/:id`. Dashboard từng công trình: `/buildings/:buildingId/dashboard`. Chi tiết hệ thống: `/buildings/:buildingId/systems/:systemTypeId`.

URL cũ được chuyển tiếp, ví dụ `/repairs/revenue` → `/repairs?tab=revenue`, `/hr/materials` → `/materials`, `/assignments/schedule` → `/reports/employee`, `/assignments/list` → Sự cố.

### Dashboard — `/`

Ba khối KPI bấm được:

- **Quản lý công trình** — dự án đang thực hiện / lên kế hoạch, hạng mục nhỏ đang làm / chờ thực hiện
- **Quản lý bảo trì** — tới hạn, quá hạn và các chỉ số kế hoạch
- **Nhân sự** — chỉ số lực lượng (khi có quyền)

Dưới KPI là ba cột: lịch hôm nay, sửa chữa gần đây, sự cố gần đây. Mỗi dòng mở modal chi tiết.

### Bảng công việc — `/tasks`

Một bảng duy nhất gom việc từ năm nguồn: **Sự cố, Sửa chữa, Bảo trì, Hạng mục nhỏ, Dự án**.

| Vùng | Nội dung |
|------|----------|
| KPI | Đang giữ: quá hạn, hôm nay, đang làm, chờ thực hiện. Đã kết thúc: có ảnh, thiếu ảnh, hoàn thành hôm nay. Bấm KPI để thu hẹp. |
| Chip nguồn | Lọc theo loại việc, kèm số lượng. |
| Trạng thái | **Đang giữ** · **Đã xong** · **Đã bàn giao** · **Tất cả** |
| Tuần | Tuần trước / tuần sau, chọn ngày, về tuần này. Cột: quá hạn, từng ngày, chưa phân công, chưa xếp ngày. |
| Người hôm nay | Chip nhân sự đang có việc trong ngày. |
| Đang giữ | Timeline theo **công trình** (lane). Mobile chuyển danh sách hẹp. |
| Đã kết thúc | Cột theo nguồn: Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ, Dự án. |
| Drawer | Chi tiết việc, trạng thái, bàn giao, ảnh theo giai đoạn (trước / đang làm / sau / phát sinh / bàn giao / hoàn thành). |

Người điều phối lọc thêm theo nhân viên. Có thể mở đúng một phiếu qua query `source`. Quyền module `tasks`: xem và sửa (không tạo/xóa trên bảng này — phiếu gốc tạo ở module nguồn).

### Quản lý công trình

**Tổng quan** (`/construction-mgmt/overview`): thẻ và biểu đồ trạng thái dự án (kế hoạch, đang làm, chờ nghiệm thu, đã nghiệm thu, đã đóng) và hạng mục nhỏ (chờ, đang làm, hoàn thành, đã hủy, đã chuyển bảo hành). Danh sách cần chú ý, bấm để vào trang chi tiết.

**Dự án** (`/projects`): lưới thẻ, KPI theo trạng thái, thêm / sửa / xóa, xuất báo cáo. Trạng thái: Lập kế hoạch → Đang thực hiện → Chờ nghiệm thu → Đã nghiệm thu / Đã đóng / Đã hủy.

**Workspace** (`/projects/:id`), các tab:

- Bảng tiến độ — WBS + Gantt, phụ thuộc, baseline, đường găng, zoom
- Phân công
- Tổng quan
- Nhân sự
- Tài liệu

Thanh công cụ: tải lại, xuất báo cáo (PDF / Excel), chuyển bảo hành, nghiệm thu, đóng dự án.

**Hạng mục nhỏ** (`/assignments/construction`): danh sách công việc thi công ngắn. Lọc trạng thái (chờ thực hiện, đang làm, hoàn thành, đã hủy), người phụ trách, năm. Có nhật ký ngày công và xuất báo cáo. Hạng mục hoàn thành có thể chuyển sang công trình bảo hành.

### Quản lý bảo trì

**Tổng quan** (`/maintenance/overview`): danh mục / khu vực / công trình, hoạt động và ngừng; ưu tiên bảo trì tới hạn và quá hạn; danh sách cảnh báo dẫn sang tab kế hoạch.

**Công Trình Bảo Trì** (`/buildings/list`): khung chia đôi. Cột trái là cây danh mục → khu vực → công trình. Cột phải là danh sách hoặc chi tiết công trình đang chọn. Từ một công trình mở dashboard riêng và từng hệ thống (camera, báo cháy, PCCC, access control…).

**Thiết bị bảo trì** (`/equipment`): bộ lọc danh mục, khu vực, công trình, hệ thống, trạng thái (hoạt động, ngừng, lỗi, bảo trì, bảo hành). Bảng desktop và danh sách mobile, xuất báo cáo.

**Kế hoạch bảo trì** (`/maintenance` và `/maintenance/projects`), năm tab:

| Tab | Việc làm |
|-----|----------|
| Thời hạn hợp đồng | Công trình theo hạn hợp đồng |
| Đợt bảo trì | Các đợt trong năm đang chọn |
| Bảo trì tới hạn | Việc sắp đến hạn |
| Bảo trì quá hạn | Việc trễ hạn |
| Chu kỳ | Chu kỳ theo số tháng (ví dụ 3, 4, 6) |

Drawer dùng để lập lịch, sửa đợt, xem chi tiết tới hạn / quá hạn. Cache Redis và service `plan-cache-warmer` giữ danh sách kế hoạch nóng.

**Biên bản bảo trì** (`/maintenance/reports`): danh sách biên bản, xem và xuất.

**Lịch sử bảo trì** (`/maintenance/history`, kèm `/:id`): nhật ký các lần đã thực hiện.

### Công Trình Bảo Hành — `/maintenance/warranty-projects`

Menu cấp một, nằm giữa **Quản lý bảo trì** và **Bảo trì & Sửa chữa**.

Bảng tiến độ bảo hành: còn bảo hành, sắp hết (30 ngày), hết bảo hành, chưa bắt đầu. Thời hạn chọn 6–36 tháng hoặc số tháng tùy ý (1–120). Dòng có nguồn mở lại tài liệu dự án hoặc hạng mục nhỏ đã chuyển sang.

### Bảo trì & Sửa chữa

**Tổng quan** (`/incidents-repairs/overview`): KPI và biểu đồ cho điều phối bảo trì, sự cố, sửa chữa, doanh thu. Lọc theo khoảng thời gian, bấm thẻ để vào trang con.

**Bảo trì** (`/assignments/add`): phân công việc bảo trì đột xuất / theo đợt, nhật ký, xuất báo cáo. FAB và `?create=1` mở form tạo.

**Sự cố** (`/incidents`): hai cách xem — **Theo công trình** (bảng việc) và **Danh sách**. Lọc mức độ, trạng thái. Có chuyển giao, timeline phân công, ảnh, PDF xác nhận. `?create=1` mở phiếu mới.

**Sửa chữa** (`/repairs`): hai tab trên cùng một trang.

- **Sửa chữa** — phiếu, bảo hành, chi phí, ảnh trước/sau, in phiếu
- **Doanh thu** — KPI và danh sách phiếu có thu. Module quyền `repairs_revenue` riêng, không có mục sidebar

### Quản lý Nhân sự

Nhóm menu dành cho quản trị và vai trò được cấp (mặc định `admin`, `manager`, `hr`).

**Tổng quan** (`/hr/overview`): chế độ ngày hoặc tháng. KPI lực lượng, panel kỹ thuật, danh sách nhanh, biểu đồ xu hướng theo ngày trong tháng.

**Nhân viên** (`/hr`): ba tab — **Nhân viên**, **Đội ngoài**, **Phòng ban**. Thêm, sửa, cho nghỉ việc.

**Chấm công** (`/hr/attendance`), chọn tháng:

| Tab | Nội dung |
|-----|----------|
| Bảng chấm công | Ma trận ngày: cả ngày (V), nửa sáng (S), nửa chiều (C), nghỉ phép (X) |
| Ngày nghỉ - lễ | Lịch nghỉ lễ |
| Nghỉ phép | Đơn, trạng thái chờ duyệt / đã duyệt / từ chối / đã hủy |
| Nghỉ việc | Nhân sự đã nghỉ |
| Ngoài giờ (OT) | Giờ tăng ca, gồm Chủ nhật |

**Lịch công tác** (`/reports/employee` và các URL `/reports/*` còn lại): gom lịch từ bảo trì, sự cố, sửa chữa, hạng mục nhỏ và dự án.

Ba chế độ xem: **Thẻ**, **Danh sách**, **Thống kê**.

Thống kê phân công nhân sự:

- Tab phòng ban: Kỹ thuật / Đội ngoài
- Nguồn: Dự án, Hạng mục nhỏ, Sửa chữa, Sự cố, Bảo trì
- Vai trò: người phụ trách / nhân sự thực hiện
- Metric: lượt việc, số người phụ trách, số người thực hiện, số site
- Drawer chi tiết và timeline; xuất báo cáo

API: `GET /api/work-schedule/staff-assignment-stats/` và `…/details/`.

**KPI** (`/hr/kpi`) tạm ẩn trên menu và route, chờ phát triển. Module `hr_kpi` vẫn nằm trong ma trận quyền.

### Quản lý vật tư — `/materials`

| Tab | Nội dung |
|-----|----------|
| Danh sách vật tư | Tài sản theo danh mục, vị trí, trạng thái tồn / đang cấp |
| Lịch sử mượn / trả | Phiếu mượn và phiếu trả, xuất Excel / PDF |
| Cảnh báo quá hạn | Phiếu quá ngày trả dự kiến |

Thủ kho (`warehouse_keeper`) vào thẳng trang này sau đăng nhập.

### Tài Nguyên

Ba thư viện file dùng chung một màn hình (`ResourcesPage`), khác phạm vi lọc:

| Trang | Phạm vi | File |
|-------|---------|------|
| Hướng dẫn vận hành | Hệ thống + hãng | PDF, Word, Excel, ảnh |
| Tài liệu hệ thống | Hệ thống + hãng | như trên |
| Tài liệu theo công trình | Công trình + hệ thống | như trên |

Thanh lọc, tìm kiếm, phân trang, drawer thêm/sửa, xem và tải file. Mobile dùng danh sách thẻ. Hãng thêm ngay trên form khi đang lọc theo hệ thống.

**Quản lý cấu hình hệ thống** (`/resources/system-config`): mật khẩu và thông số thiết bị theo công trình + hệ thống. Giá trị nhạy cảm che mặc định, bấm để hiện. Sao chép một dòng, xuất PDF / Excel.

**Công cụ** (`/resources/tools`): tính trên trình duyệt, không ghi database. Mỗi kết quả xuất PDF. Tab đang chọn được nhớ theo user.

| Tab | Việc tính |
|-----|-----------|
| Chia subnet IP | Chia mạng |
| Công suất UPS | Công suất nguồn lưu điện |
| Tính thuế ngược | VAT |
| Tính băng thông | Băng thông |
| Tạo Password | Mật khẩu |

Mục này không có module quyền riêng. Menu hiện khi user xem được ít nhất một trong: hướng dẫn vận hành, tài liệu theo công trình, tài liệu hệ thống.

### Hệ thống

Chỉ tài khoản quản trị (nhóm `adminOnly`).

| Trang | Giao diện |
|-------|-----------|
| Quản trị viên (`/users`) | Tab **Tài khoản** (đăng nhập Web UI) và **Vai trò**. Mỗi tài khoản gắn một **hồ sơ nhân viên** (cột Hồ sơ nhân viên; thẻ "Chưa liên kết hồ sơ" để lọc tài khoản còn thiếu). Người phụ trách, tin Telegram và phạm vi việc của tài khoản tính theo hồ sơ đó. Mật khẩu tối thiểu 8 ký tự, qua bộ kiểm tra độ mạnh của Django. Form vai trò mở ma trận quyền đúng cây menu. |
| Backup (`/backup`) | Tạo, tải, khôi phục file `.zip`. Lịch theo thứ trong tuần, chạy bởi `backup-cron`. |
| Log (`/log`) | Nhật ký: thời điểm, người, hành động, module, đối tượng, IP. Lọc module và hành động. Thẻ tổng sự kiện, đăng nhập, tạo, cập nhật, xóa. |
| Cấu hình máy chủ (`/system/host`) | Hostname, OS, Python, Django, uptime. Bốn thẻ: CPU, RAM, dung lượng database, file đính kèm. Bảng dung lượng theo nhóm menu (bản ghi, database, file, % ổ đĩa). Nút làm mới gọi `GET /api/system/host/?refresh=1`. Khu **Tác vụ nền**: lần chạy cuối, số lần chạy và lỗi trong 24 giờ, lịch sử, nút **Chạy ngay**, và các cảnh báo hệ thống đang mở. |
| Telegram (`/system/telegram`) | Cấu hình bot gửi việc trong ngày cho nhân viên theo lưới phân công (giờ gửi, loại việc, người nhận) và khu **Cảnh báo hệ thống** (bật/tắt, người nhận, ngưỡng ổ đĩa, gửi thử). Nhật ký gửi tin. |

#### Bot Telegram

- **Liên kết nhân viên**: trong form nhân viên bấm **Liên kết Telegram**, nhân viên mở link và bấm Start. Cột **Telegram** ở trang Nhân viên cho biết đã liên kết chưa.
- **Gửi việc theo giờ**: đến giờ cài đặt, mỗi người nhận một tin gồm các việc hôm nay (hoặc ngày mai) của 5 nguồn: bảo trì, sự cố, sửa chữa, hạng mục nhỏ, dự án. Lịch không đổi thì không gửi lại.
- **Gửi ngay khi đổi phân công**: sự cố mới, thêm/rút người, đổi ca trên lưới phân công.
- **Cảnh báo hệ thống** cho người được chọn:
  - backup lỗi, trễ lịch hoặc treo;
  - tác vụ nền ngừng chạy hoặc lỗi 3 lần liên tiếp;
  - ổ đĩa vượt ngưỡng;
  - Redis không phản hồi.

  Mỗi sự cố nhắc lại sau 6 giờ nếu chưa hết, và có tin báo khi đã ổn.
- Token bot lưu mã hóa trong database.

---

## Phân quyền

Ma trận `view | create | edit | delete` theo module. Sidebar, route (`PermissionRoute`) và modal vai trò đọc cùng `NAVIGATION_TREE`.

| Role code | Giao diện mặc định |
|-----------|-------------------|
| `admin` | Toàn bộ menu, gồm Hệ thống |
| `manager` | Toàn bộ module nghiệp vụ và hệ thống |
| `hr` | Dashboard + cả nhóm Nhân sự; xem Bảng công việc. Không vào Quản trị viên / Backup / Log / Máy chủ |
| `project_manager` | Tổng quan công trình, dự án và hạng mục nhỏ (xem / tạo / sửa), Bảng công việc, Tài nguyên (không xóa) |
| `sale` | Xem các module ngoài Nhân sự và Hệ thống; tạo và sửa dự án |
| `office` | Xem các module ngoài Nhân sự và Hệ thống |
| `warehouse_keeper` | Dashboard + CRUD vật tư. Trang mặc định `/materials` |
| `technician` | Không vào Web UI (`NO_UI_ROLES`) |

Quyền tinh chỉnh trên từng vai trò. Seed quyền cũ (key module đời trước) được thay bằng template hiện tại khi đăng nhập.

---

## Cấu trúc dự án

```
Maintenance-ops/
├── backend/                 # Django API
│   ├── app/                 # Models, ViewSets, services, migrations
│   │   ├── services/        # project, HR, warehouse, staff tasks, host, …
│   │   └── management/commands/
│   ├── maintenance_ops/     # settings, urls, wsgi
│   ├── media/
│   ├── requirements.txt
│   └── .env.example
├── frontend/                # React + Vite SPA
│   └── src/
│       ├── components/Layout/    # AppLayout, chuông, mobile nav
│       ├── features/
│       │   ├── botSearch/        # ô tìm trên header
│       │   └── quickActionFab/   # nút tạo sự cố / sửa chữa / bảo trì
│       ├── pages/
│       │   ├── dashboard/
│       │   ├── tasks/            # Bảng công việc
│       │   ├── projects/         # lưới + workspace WBS/Gantt
│       │   ├── constructionOverview/
│       │   ├── buildings/        # cây công trình bảo trì
│       │   ├── Maintenance/      # kế hoạch, tab chu kỳ
│       │   ├── maintenanceOverview/
│       │   ├── incidents/ repairs/ incidentsRepairsOverview/
│       │   ├── warranty/
│       │   ├── workSchedule/     # lịch công tác + thống kê phân công
│       │   ├── hr/ hrOverview/
│       │   ├── resources/        # tài liệu + cấu hình hệ thống
│       │   ├── tools/            # subnet, UPS, thuế, băng thông, mật khẩu
│       │   └── SystemHost.jsx
│       ├── utils/                # api, navigationConfig, pageTitle, permissions
│       └── store/                # authStore (Zustand)
├── .github/workflows/ci.yml # CI: test backend (MySQL 8), kiểm tra migration, build frontend
├── docs/
├── nginx/
├── scripts/                 # script triển khai; scripts/legacy/ là script cũ không dùng
├── docker-compose.yml
├── start-dev.bat / stop-dev.bat / restart.bat
├── README.md
├── README_FIXES.md
└── DEPLOY_NOW.md
```

Thêm một trang menu: thêm node vào `NAVIGATION_TREE`, khai báo route trong `App.jsx`, thêm cùng `module` vào `MODULE_ACTIONS` (`backend/app/services/role_permissions.py`). Sidebar và ma trận quyền cập nhật theo cây đó.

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
| GET | `/api/search-index/` · `/api/search/` | Chỉ mục và tìm trực tiếp |
| GET | `/api/system/host/` | CPU, RAM, dung lượng theo menu |
| GET | `/api/system/jobs/` · `/api/system/jobs/<job>/runs/` | Tác vụ nền và cảnh báo đang mở · lịch sử chạy |
| POST | `/api/system/jobs/<job>/run/` | Chạy tay một tác vụ (`telegram_tick`, `system_watch`, `plan_warm`) |
| GET · PUT | `/api/system/telegram/` | Cài đặt bot Telegram |
| POST | `/api/system/telegram/check/` · `send-now/` · `alert-test/` | Kiểm tra bot · gửi việc ngay · gửi thử cảnh báo |
| GET | `/api/system/telegram/logs/` | Nhật ký gửi tin |
| GET · POST | `/api/users/:id/telegram/` | Trạng thái liên kết · `{action: "link" \| "test"}` |
| GET · PUT | `/api/backup-drive/` | Cài đặt Google Drive (không trả khóa service account) |
| POST | `/api/backup-drive/check/` · `sync/` · `upload/<backup_id>/` | Kiểm tra kết nối · đồng bộ ngay · đẩy một bản |
| GET · POST | `/api/backup-drive/files/` · `files/<file_id>/download/` | Bản trên Drive · tải về máy chủ |

### Tài nguyên chính (DRF router)

- `buildings/`, `equipment/`, `system-types/`, `organizations/`
- `maintenance/schedules|cycles|plans|plan-items|history|reports|logs/`
- `incidents/`, `repairs/`
- `projects/` + `project-phases|items|tasks|…|acceptances/` · `GET …/full-report/`
- `personnel/assignments|tasks|work-logs/`, `construction-works/`
- `warranty-projects/`, `reports/`
- `staff-tasks/` · `…/assignees/` · `…/status/` · `…/handover/` · `…/photos/`
- `resource-files/`, `resource-brands/`, `system-device-configs/`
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

### Worker nền

| Container | Vòng lặp | Việc |
|-----------|----------|------|
| `backup-cron` | 60 giây | `run_scheduled_backups` → `sync_backups_to_drive` → `backup_restore_check` → `telegram_tick` → `system_watch` |
| `plan-cache-warmer` | 240 giây (`WARM_INTERVAL`) | `warm_from_schedules` → `system_watch` |

Mỗi lần chạy được ghi lại và xem ở **Hệ thống → Cấu hình máy chủ → Tác vụ nền**. `system_watch` chạy ở cả hai container để worker này phát hiện worker kia ngừng.

### Backup

**Trong app (Admin):** Hệ thống → Backup — tạo/tải/restore `.zip`; lịch chạy qua `backup-cron`.

**Google Drive:** Hệ thống → Backup → khu **Google Drive**. Mỗi bản backup được đẩy lên một thư mục trong Shared Drive của công ty (service account), giữ 15 bản mặc định, có nút tải bản trên Drive về để khôi phục. Mỗi ngày tác vụ **Kiểm tra bản backup** mở bản mới nhất để chắc chắn khôi phục được. Cài đặt: [docs/HUONG_DAN_BACKUP_GOOGLE_DRIVE.md](./docs/HUONG_DAN_BACKUP_GOOGLE_DRIVE.md).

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

### Version 1.4 — backup ngoài máy chủ

- **Backup lên Google Drive** (Shared Drive, service account): tự đẩy bản mới, giữ N bản, thử lại khi lỗi, tải bản trên Drive về để khôi phục
- **Kiểm tra khôi phục hằng ngày**: mở zip, kiểm tra `database.sql` và bảng cốt lõi, xác nhận còn bản sao trên Drive
- Cảnh báo Telegram khi Drive lỗi kết nối, đẩy lỗi, bản mới nhất chưa lên Drive, hoặc kiểm tra khôi phục thất bại
- Trang Backup dùng bộ component chuẩn (StatusTag, RowActions), thêm cột Google Drive

### Version 1.3 — vận hành ổn định

- **Bot Telegram**: gửi việc trong ngày theo lưới phân công, gửi ngay khi đổi phân công, liên kết nhân viên bằng link Start
- **Cảnh báo hệ thống qua Telegram**: backup lỗi/trễ/treo, tác vụ nền ngừng hoặc lỗi liên tục, ổ đĩa sắp đầy, Redis
- **Tác vụ nền** trên trang Cấu hình máy chủ: trạng thái, lịch sử, chạy tay
- Token bot Telegram lưu mã hóa
- CI GitHub Actions; dọn file tạm và script cũ khỏi thư mục gốc; bỏ `backend/staticfiles/` khỏi git
- Sửa middleware DB làm hỏng transaction của test API
- **Backup theo lịch bù khung giờ bị lỡ** (máy tắt đúng giờ backup thì chạy ngay khi bật lại); lỗi thì chờ 30 phút mới thử lại; bản kẹt "đang xử lý" quá 3 giờ được đánh dấu bị ngắt; lưu đúng "Lần chạy cuối"
- Cảnh báo khi bản backup "hoàn thành" không còn file trên máy chủ
- Sửa quyền vai trò `office` / `sale` (và mọi cài đặt mới): seed quyền đời đầu được migration chèn thêm vài key mới bị nhận nhầm là ma trận mới, làm mất quyền xem Kế hoạch / Biên bản / Lịch sử bảo trì, Bảo hành, Sửa chữa, Điều phối, Hạng mục nhỏ, Vật tư
- Sửa rollup dự án có thể ngừng tính lại sau một giao dịch bị rollback; sửa nhật ký bỏ sót "tạo công việc" khi trùng số id với dự án; % tham gia nhân sự chỉ tính ngày công từ lưới phân công

### Version 1.2 — cấu trúc giao diện hiện tại

- **Bảng công việc** (`/tasks`): timeline theo tuần và công trình, cột đã xong theo nguồn, drawer ảnh hiện trường
- **Công Trình Bảo Hành** đưa lên menu cấp một
- **Tài nguyên**: hướng dẫn vận hành, tài liệu hệ thống, tài liệu theo công trình, cấu hình thiết bị (che mật khẩu, xuất PDF/Excel)
- **Công cụ** trên trình duyệt: subnet, UPS, thuế ngược, băng thông, mật khẩu
- **Cấu hình máy chủ**: CPU, RAM, database, file, dung lượng theo nhóm menu
- **Sửa chữa** gộp tab Doanh thu; mục doanh thu không còn trên sidebar
- Khung app: chuông, Bot Search, FAB tạo nhanh, menu mobile
- Nhân sự: tab Đội ngoài; chấm công thêm nghỉ lễ, nghỉ việc, OT
- KPI nhân sự tạm ẩn khỏi menu
- Vai trò `hr` và ma trận quyền tách module theo từng trang

### Version 1.1

- Module **Dự án**: workspace WBS + Gantt, báo cáo PDF, phân quyền `project_manager` / `sale`
- **Quản lý nhân sự**: chấm công, nghỉ phép, overtime
- **Quản lý vật tư** kho thiết bị
- **Lịch công tác** đa nguồn; chế độ **Thống kê phân công nhân sự**
- Redis cache kế hoạch bảo trì + `plan-cache-warmer`
- Backup theo lịch (`backup-cron`), health checks, Gunicorn production
- Gỡ AI chat / Ollama khỏi stack chạy thật
- Sửa lỗi ops (502/404, media, routing) — xem `README_FIXES.md`

### Version 1.0

- Bảo trì công trình và thiết bị, sự cố, sửa chữa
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
