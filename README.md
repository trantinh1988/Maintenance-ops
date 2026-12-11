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
| **Vật tư** | Kho thiết bị, xuất / nhận trả nhiều thiết bị một phiếu, đang mượn theo người, tin Telegram xác nhận |
| **Tài nguyên** | Tài liệu vận hành, tài liệu hệ thống, tài liệu theo công trình, cấu hình thiết bị, công cụ tính |
| **Hệ thống** | Người dùng & vai trò, backup, nhật ký, cấu hình máy chủ và tác vụ nền, bot Telegram (gửi việc + cảnh báo hệ thống) |

### Kiến trúc

| Tầng | Công nghệ |
|------|-----------|
| **Backend** | Django **4.2.13** + Django REST Framework 3.14, JWT (simplejwt), Gunicorn, WhiteNoise |
| **Database** | MySQL 8.0 (production / Docker / test) |
| **Cache** | Redis 7 (tùy chọn; `REDIS_URL`) — cache kế hoạch bảo trì |
| **Frontend** | React 18 + Vite 5 + Ant Design 5 + Zustand + React Router 6 |
| **Hạ tầng** | Docker Compose (MySQL, Redis, backend, frontend/nginx, backup-cron, plan-cache-warmer, reverse proxy) |

> **Lưu ý:** Trợ lý AI / Ollama đời cũ đã gỡ (mã và tài liệu đã xóa 2026-11-12). Tra cứu trên header dùng **Trợ lý tra cứu** (Gemini, chỉ đọc); ô tìm kiếm Bot Search cũ đã gỡ (2026-10-29).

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
- MySQL 8 (Docker ở `localhost:3307`), cấu hình trong `backend/.env`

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
# chỉnh MYSQL_* / REDIS_URL
pip install -r requirements.txt
# python manage.py migrate && python manage.py runserver  (MySQL; chuỗi migration không chạy được trên SQLite)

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

### Tài khoản quản trị đầu tiên

Không có mật khẩu mặc định. Lần đầu chạy trên DB trống:

1. **Khởi tạo ở trang Đăng nhập** (mặc định, `DEFAULT_ADMIN_PASSWORD` để trống): migrator in **mã khởi tạo** ra log —
   `docker compose logs migrator` (xem lại: `docker compose run --rm migrator python manage.py first_setup_code`).
   Mở trang Đăng nhập → màn «Khởi tạo quản trị» → nhập mã, tên đăng nhập, họ tên, mật khẩu. Có quản trị viên rồi thì màn này đóng vĩnh viễn.
   Cần `SECRET_KEY` ngẫu nhiên ≥ 32 ký tự (mã suy từ khóa này; khóa mẫu = màn khởi tạo bị khóa).
2. **Hoặc** đặt `DEFAULT_ADMIN_PASSWORD` trong `.env` → tạo tài khoản `admin` với mật khẩu đó, phải đổi ở lần đăng nhập đầu.

Dữ liệu mẫu (`manager` / `tech1` / `tech2` + công trình giả) chỉ nạp khi `SEED_DEMO_DATA=true` — chỉ dùng cho máy thử.
Quên mật khẩu admin: `docker compose run --rm migrator python manage.py ensure_default_admin --reset-password` (cần `DEFAULT_ADMIN_PASSWORD`).
Kỹ thuật viên (`technician`) không vào Web UI.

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
| **Sidebar (desktop)** | Menu tối, thu gọn được, chia mục Hằng ngày · Tổng quan · Công trình & tài sản · Quản lý · Hệ thống. Mục Sự cố, Sửa chữa, Điều phối bảo trì, Hạng mục nhỏ, Dự án có số đếm (đỏ = có việc quá hạn), cùng số với trang Hôm nay. |
| **Thanh dưới (mobile, &lt; 768px)** | Hôm nay · Lịch · **(+) Tạo nhanh** (người không có quyền tạo, vd. kỹ thuật phụ trách: nút **Hôm nay** = Bảng công việc, kéo việc hôm nay lên đầu) · Việc (bảng các nhóm việc hằng ngày kèm số) · Menu (menu đầy đủ). Nút (+) nổi của từng trang tự nâng lên trên thanh. |
| **Header** | Tiêu đề trang, ô **Tìm nhanh (Ctrl+K)**, nút **+ Tạo nhanh**, Trợ lý tra cứu, chuông thông báo, menu tài khoản. |
| **Tìm nhanh (Ctrl+K)** | Gõ không dấu cũng được: mã phiếu (sự cố, sửa chữa, hạng mục nhỏ, dự án — mở thẳng phiếu), công trình (một dòng kèm số việc đang mở theo loại → trang Tổng hợp công trình), nhân viên (→ Lịch công tác của người đó), trang trong menu, thao tác tạo mới, các danh sách cần xem (sự cố quá hạn, sửa chữa chờ trả khách…), và "Hỏi Trợ lý tra cứu" (điền sẵn câu hỏi). Chỉ hiện mục người dùng có quyền xem. |
| **Tạo nhanh** | Ghi nhận sự cố, Nhận sửa chữa, Phân công bảo trì, Thêm hạng mục nhỏ, Tạo dự án — mở form có sẵn của trang (`?create=1`), theo quyền Tạo. |
| **Phiên** | F5 giữ đăng nhập. Đóng tab kết thúc phiên trình duyệt. Backend hết hạn JWT sau 8 giờ. Tự đăng xuất khi không hoạt động. |

**Chuông** nhóm sự kiện: cập nhật công việc, sự cố mới, sửa chữa mới, dự án mới, hạng mục nhỏ mới (`GET /api/bell-feed/`).

**Thông báo đẩy** (điện thoại / máy tính, kể cả khi đã đóng app): chuông → «Nhận trên điện thoại / máy tính» → bật trên từng thiết bị, chọn nhóm nhận (Việc giao cho tôi · Phiếu mới / giao việc · Cập nhật của người phụ trách), Gửi thử. Ai được nhận: ô «Thông báo đẩy» trên tab Vai trò; bật / tắt toàn hệ thống và xem thiết bị ở Hệ thống → Cài đặt. Cần https. iPhone / iPad (iOS 16.4+): Safari → Chia sẻ → «Thêm vào MH chính», mở app từ biểu tượng đó rồi mới bật được.

**Trợ lý tra cứu** (nút robot trên header, quyền `data_assistant`): hỏi số liệu bằng tiếng Việt qua Gemini, vd. "Hôm nay có bao nhiêu công việc cần thực hiện?", "Thống kê công trình cần bảo trì tháng này", "Anh Hoàng Chí tuần này đã làm những việc gì?", "Công trình nào sắp hết bảo hành?", "Hôm nay ai nghỉ phép?", "Tháng này ai làm OT nhiều nhất?", "Thống kê số lượng camera Coopmart Trảng Bàng". Phạm vi: lịch công tác, bảo trì, thiết bị (đếm theo số lượng), sự cố, sửa chữa + doanh thu, dự án, hạng mục nhỏ, công trình bảo hành, chấm công, nghỉ phép, số ngày phép, OT. Câu trả lời ngắn (con số chính trước) + dải số liệu + bảng chi tiết sắp theo công trình (bỏ cột trống; Xuất Excel / PDF / In, nút mở bản ghi trên trang gốc). **Chỉ đọc**: Gemini chỉ gọi được 17 hàm xem / thống kê dựng sẵn (không có SQL tự do, không có hàm ghi), các hàm chạy qua kết nối CSDL chỉ đọc, và chỉ trả dữ liệu người hỏi có quyền xem. Tên người tìm có / không dấu, bỏ xưng hô; trùng nhiều người thì trợ lý hỏi lại. "Tuần này" tính từ Thứ Hai, giờ Việt Nam. Nhật ký câu hỏi ở trang Log → nút **Trợ lý tra cứu**. Cấu hình (bật / tắt, model, số câu / người / ngày, số lượt Gemini / ngày) ở Hệ thống → Cài đặt.

**Tài khoản** (avatar): Thông tin cá nhân, Đăng xuất.

**Tra cứu tài liệu qua bot Telegram / Zalo** (ô **Tra cứu tài liệu qua bot** trên tab Vai trò; mặc định quản trị, quản lý, QL dự án, kỹ thuật viên — ô này không cho kỹ thuật viên vào web): nhân viên hỏi bot bằng tiếng Việt, Gemini trả lời **chỉ từ tài liệu** ở Tài nguyên (Hướng dẫn vận hành, Tài liệu kỹ thuật) kèm nguồn; bot không tra được dữ liệu công việc. Telegram: `/tailieu <câu hỏi>` (có trong menu lệnh «/»); Zalo: `tl <câu hỏi>`, `tài liệu …` hoặc `? …`. Trong 15 phút sau đó cứ nhắn tiếp câu hỏi, «thoát» để kết thúc. Dưới câu trả lời có nút **📄 tài liệu · tr. N** (Zalo: mã trả lời) → bot gửi ảnh trang PDF đó (Zalo cần tên miền sự kiện https). Giới hạn 20 câu / người / ngày, dùng chung hạn mức Gemini của Trợ lý tra cứu; Trợ lý tắt ở Hệ thống → Cài đặt thì bot cũng không trả lời. Nhật ký ở trang Log → Trợ lý tra cứu (hội thoại `bot-telegram` / `bot-zalo`).

### Cây menu

Thứ tự sidebar hiện tại (sắp lại 2026-10-30, route và quyền không đổi). Mục đánh dấu *ẩn* vẫn có route và module quyền, không hiện trên menu.

```
HẰNG NGÀY
  Hôm nay                                          /
  Lịch công tác            (admin / vai trò được cấp)  /reports/employee
  Bảng công việc                                   /tasks
  Sự cố                                            /incidents
  Sửa chữa                                         /repairs
  Doanh thu *ẩn — tab trong Sửa chữa*              /repairs?tab=revenue
  Điều phối bảo trì                                /assignments/add
  Hạng mục nhỏ                                     /assignments/construction
  Dự án                                            /projects

TỔNG QUAN
  Dự án & Hạng mục nhỏ                             /construction-mgmt/overview
  Bảo trì                                          /maintenance/overview
  Sự cố & Sửa chữa                                 /incidents-repairs/overview
  Nhân sự                  (admin / vai trò được cấp)  /hr/overview

CÔNG TRÌNH & TÀI SẢN
  Khách hàng                                       /customers
  Công trình bảo trì                               /buildings/list
  Thiết bị bảo trì                                 /equipment
  Công trình bảo hành                              /maintenance/warranty-projects
  Hồ sơ bảo trì
    Kế hoạch bảo trì                               /maintenance/projects
    Biên bản bảo trì                               /maintenance/reports
    Lịch sử bảo trì                                /maintenance/history

QUẢN LÝ
  Nhân sự                  (admin / vai trò được cấp)
    Nhân viên                                      /hr?tab=employees
    Chấm công                                      /hr/attendance
    Duyệt OT                                       /hr/ot-review
    Cài đặt OT                                     /hr/ot-settings
    Công tác phí                                   /hr/travel-allowance
    KPI *ẩn, chờ phát triển*                       /hr/kpi
  Vật tư                                           /materials
  Tài nguyên
    Hướng dẫn vận hành                             /resources/operation
    Tài liệu kỹ thuật                              /resources/system-info
    Hồ sơ công trình                               /resources/technical
    Tài khoản thiết bị                             /resources/system-config
    Công cụ kỹ thuật                               /resources/tools
    Chuyển đổi tài liệu                            /resources/pdf-convert

Hệ thống                   (admin)
  Quản trị viên                                    /users
  Backup                                           /backup
  Log                                              /log
  Cấu hình máy chủ                                 /system/host
  Telegram                                         /system/telegram
  Cài đặt                                          /system/settings
```

Workspace dự án nằm ở `/projects/:id`. Dashboard từng công trình: `/buildings/:buildingId/dashboard`. Tổng hợp công trình (mọi việc đang mở + dòng thời gian theo năm của sự cố, sửa chữa, bảo trì, hạng mục nhỏ, dự án): `/buildings/:buildingId/activity`. Chi tiết hệ thống: `/buildings/:buildingId/systems/:systemTypeId`.

URL cũ được chuyển tiếp, ví dụ `/repairs/revenue` → `/repairs?tab=revenue`, `/hr/materials` → `/materials`, `/assignments/schedule` → `/reports/employee`, `/assignments/list` → Sự cố.

### Hôm nay (Dashboard) — `/`

Trang cho người quản lý vận hành: toàn đội hôm nay đang làm gì, chỗ nào cần can thiệp. Mỗi con số chỉ hiện một lần, bấm vào mở đúng danh sách đã lọc.

1. **Tình hình & cần xử lý** — 5 thẻ Sự cố · Sửa chữa · Bảo trì · Hạng mục nhỏ · Dự án: số chính (đang mở / đang làm), các dòng đỏ / cam có nút hành động (quá hạn, chưa phân công, chờ trả khách, tới hạn…) kèm gợi ý (quá hạn lâu nhất bao nhiêu ngày, bao nhiêu chưa điều phối, tiến độ trung bình so kế hoạch).
2. **Việc hôm nay** (lọc Chưa bắt đầu / Đang làm / Xong, theo loại việc, cảnh báo người trùng ca; mỗi dòng có 📷 số ảnh hiện trường và ✓ đã làm hôm nay) và **Hàng đợi sự cố & sửa chữa** (quá hạn lên đầu, nút Giao cho phiếu chưa có người).
3. **Đội kỹ thuật hôm nay** — timeline theo người (Kỹ thuật / Đội ngoài, Theo người / Theo công trình): thanh màu theo loại việc, nét đứt = chờ, mờ = xong, cờ "Trùng giờ", vạch cam = OT, 📷 / ✓ / ! = ảnh hiện trường · đã làm hôm nay · quá giờ bắt đầu chưa có dấu hiện trường; chân thẻ = số người chưa có việc và nghỉ phép. Cần quyền Lịch công tác; không có thì hiện thẻ Nhân sự hôm nay. Trên điện thoại timeline thành danh sách theo người.

### Bảng công việc — `/tasks`

Một bảng duy nhất gom việc từ năm nguồn: **Sự cố, Sửa chữa, Bảo trì, Hạng mục nhỏ, Dự án**. Phiếu gốc tạo / xóa ở module nguồn; ở đây người phụ trách cập nhật tiến độ.

| Vùng | Nội dung |
|------|----------|
| KPI (bấm để lọc) | Việc đang giữ: **Quá hạn**, **Lịch hôm nay**, **Chưa cập nhật** (lịch hôm nay chưa có ghi chú / ảnh / đánh dấu), **Thiếu người** (lịch hôm nay chưa có người thực hiện — quản lý), **Đang làm**, **Chờ thực hiện**. Đã kết thúc: hoàn thành, bàn giao, có ảnh, thiếu ảnh. |
| Chế độ xem | **Hôm nay** (thẻ việc nhóm Quá hạn · Hôm nay · Sắp tới 7 ngày · Chưa có lịch gần) · **Theo tuần** (lưới công trình × ngày; mobile là danh sách theo ngày) · **Danh sách** (bảng sắp xếp được, lọc trạng thái) · **Đã kết thúc** (cột theo nguồn, lọc 7 / 30 / 90 ngày). Trang nhớ chế độ xem gần nhất. |
| Thao tác nhanh trên thẻ | **Bắt đầu** (chờ → đang làm), **Đã làm hôm nay** (ngày làm cuối sẽ hỏi xác nhận vì hoàn thành phiếu). |
| Người phụ trách hôm nay | Quản lý thấy số việc, số việc chưa cập nhật và quá hạn của từng người; bấm để lọc. |
| Bộ lọc | Tìm (công trình, việc, nhân viên, ghi chú), loại việc, người phụ trách, trạng thái. Xuất Excel / PDF / In ở Danh sách và Đã kết thúc. |
| Chi tiết (drawer) | Trạng thái (Hoàn thành hỏi xác nhận), bàn giao, **dải ngày** (đánh dấu đã làm / ghi chú / ảnh từng ngày), người làm theo ngày, ghi chú, ảnh theo giai đoạn (tải nhiều ảnh một lần), nhật ký các ngày khác. Cảnh báo khi đóng mà ghi chú chưa lưu. |

**Xác nhận hoàn thành** (Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ — mọi nút Hoàn thành, kể cả trên trang nguồn): hộp xác nhận có ô **Hoàn thành lúc**. Không sửa ô = giờ sớm hơn giữa *bây giờ* và *giờ kết thúc kế hoạch*, nên xác nhận trễ (chiều cùng ngày, hôm sau, quản lý xác nhận thay) **không kéo dài lưới phân công**. Chọn giờ muộn hơn kế hoạch → hộp hỏi ai làm phần kéo dài (ngày thêm, đổi ca S → N), có cảnh báo trùng lịch và nhắc OT phải qua phiếu OT. Mỗi lần xác nhận ghi lại người xác nhận, lúc bấm, có phải xác nhận thay không; chi tiết việc hiện dòng «Hoàn thành … · X xác nhận thay lúc …». Nút **Xác nhận hoàn thành** trên thanh công cụ (quyền Xem tất cả) = thống kê xác nhận trễ (> 2 giờ) / xác nhận thay theo người phụ trách. Telegram bấm sau giờ kế hoạch: [Xong đúng giờ kế hoạch] hoặc [Xong muộn hơn → mở web] (`?complete=1`).

Link: `?view=today|week|list|closed`, `?task=<id>`, `?source_type=&source_id=&day=` (tin Telegram: mở thẳng chi tiết đúng ngày), `?source_type=&source_id=&complete=1` (mở sẵn hộp xác nhận hoàn thành). Admin / quản lý xem toàn bộ; cập nhật việc của người khác cần quyền `tasks.edit`. Người khác chỉ thấy việc mình phụ trách hoặc được phân công thực hiện (chỉ đọc).

### Quản lý công trình

**Tổng quan** (`/construction-mgmt/overview`), chọn năm / tháng:

- Thẻ số liệu: dự án đang chạy (% đã xong so với kế hoạch), chậm tiến độ, quá hạn kết thúc, chờ nghiệm thu, hạng mục đang mở / quá hạn, số người tại công trình hôm nay, ngày công trong năm.
- **Sức khỏe dự án đang chạy**: mỗi dự án một dòng, thanh tiến độ có vạch kế hoạch, độ lệch, hạn kết thúc, công việc quá hạn và tình trạng (Quá hạn, Chậm tiến độ, Có rủi ro, Trễ khởi công, Cần nghiệm thu, Chờ nghiệm thu, Đúng tiến độ, Sắp triển khai). Lọc nhanh theo tình trạng.
- **Cần xử lý**: gợi ý việc tồn đọng (dự án quá hạn / chậm, đủ 100% chưa gửi nghiệm thu, đã nghiệm thu chưa chuyển bảo hành, chưa có QL dự án, hạng mục quá hạn / trễ bắt đầu / chưa phân công / chưa có hạn…).
- Ngày công theo tháng (Dự án / Hạng mục nhỏ), mốc kết thúc 14 ngày tới, phân bố trạng thái, nhân sự tại công trình hôm nay, tải việc theo người phụ trách.

Mọi số bấm được và mở đúng danh sách đã lọc. Kỳ năm / tháng tính theo khoảng thực hiện: việc đang thi công từ kỳ trước vẫn được tính.

**Dự án** (`/projects`): dạng bảng hoặc thẻ, KPI theo trạng thái + Chậm tiến độ / Quá hạn kết thúc, bộ lọc "Cần xử lý", thêm / sửa / xóa, ghim, xuất báo cáo. Cột Tiến độ có vạch kế hoạch; cột Còn lại hiện số ngày quá hạn.

Trạng thái chỉ chuyển theo bước hợp lệ (bấm vào thẻ trạng thái): Lập kế hoạch → Đang thực hiện → Chờ nghiệm thu → Đã nghiệm thu → Đã đóng; Hủy từ các bước chưa nghiệm thu; mở lại Đã đóng → Đã nghiệm thu. Bắt đầu thực hiện tự ghi ngày bắt đầu nếu trống; nghiệm thu / đóng tự ghi ngày và người thực hiện. QL dự án không sửa được dự án đã nghiệm thu / đã đóng.

**Workspace** (`/projects/:id`), các tab:

- Dải tóm tắt luôn hiện ở đầu: đã xong so với kế hoạch, hạn kết thúc (hoặc số ngày quá hạn), công việc trễ, đến hạn 7 ngày, chưa phân công, số người tại công trình hôm nay. Bấm số để mở danh sách "Cần xử lý" và sửa công việc ngay.
- Bảng tiến độ — WBS + Gantt, phụ thuộc, baseline, đường găng, zoom. Hạng mục phải thuộc giai đoạn đã chọn; công việc tối đa 2 cấp.
- Phân công — lưới nhân sự theo ngày; ô viền cam là ngày người đó đã có việc khác cùng ca (sự cố, bảo trì, sửa chữa, hạng mục nhỏ, dự án khác), có danh sách chi tiết.
- Tổng quan — thẻ số liệu, "Cần xử lý" (quá hạn / đến hạn / chưa phân công / thiếu ngày), tiến độ từng giai đoạn so với kế hoạch, đường cong tiến độ.
- Nhân sự — đóng góp từng người, cột "Còn lịch tới". Xóa thành viên còn lịch phân công sẽ hỏi lại và có thể rút họ khỏi lưới.
- Tài liệu — tải file cấp dự án hoặc gắn vào công việc, thêm liên kết / biên bản họp, lọc theo giai đoạn, xóa.

Tiến độ kế hoạch và trạng thái quá hạn được tính lại tự động mỗi ngày (tác vụ nền "Tính lại tiến độ dự án đang chạy").

Thanh công cụ: tải lại, xuất báo cáo (PDF / Excel), bắt đầu thực hiện, gửi nghiệm thu, nghiệm thu, chuyển bảo hành, đóng dự án.

**Hạng mục nhỏ** (`/assignments/construction`): danh sách công việc thi công ngắn. Lọc trạng thái (chờ thực hiện, đang làm, hoàn thành, đã hủy), Quá hạn / Trễ bắt đầu, người phụ trách, năm. Có nhật ký ngày công và xuất báo cáo. Hạng mục hoàn thành có thể chuyển sang công trình bảo hành. Thời gian kết thúc phải sau thời gian bắt đầu; chuyển Hoàn thành tự ghi thời gian kết thúc nếu trống. Hạng mục đã hoàn thành chỉ người có quyền Xóa (hoặc admin / quản lý) được sửa, mở lại, chuyển bảo hành. Trạng thái chỉ chuyển theo bước hợp lệ (tạo mới: Chờ thực hiện / Đang làm).

- Form Thêm / Sửa: báo trùng mã ngay khi rời ô; chọn công trình đã từng làm thì điền sẵn địa chỉ, liên hệ, hệ thống, người phụ trách và cảnh báo nếu công trình còn hạng mục chưa xong; giờ mặc định 8:00 – 17:00, nút thời lượng nhanh (1 / 2 / 3 ngày, 1 tuần), tóm tắt số ngày / người / ngày công; lưới phân công đánh dấu người đã có việc khác cùng ngày (viền cam = trùng ca); lưu việc đang mở mà chưa phân công sẽ hỏi lại.
- Chi tiết: khối tóm tắt (trạng thái, quá hạn / còn N ngày, thanh thời gian, người phụ trách, nhân sự, ngày công), cảnh báo (quá hạn, trễ bắt đầu, chưa có hạn, chưa phân công, trùng lịch các ngày tới), nút Bắt đầu / Hoàn thành / Chuyển bảo hành ngay trong chi tiết, gom xuất Excel / PDF / In vào một nút.
- Danh sách: cột Trạng thái kèm nhãn Quá hạn / Trễ bắt đầu / Hết hạn hôm nay.

### Khách hàng — `/customers`

Danh sách khách hàng theo mô hình **Nhóm → Khách hàng → Công trình** (một khách hàng có nhiều công trình; mỗi siêu thị Co.opmart, mỗi khách lẻ là một khách hàng; nhà thầu làm tại công trình của người khác thì khách hàng là nhà thầu). Mỗi khách hàng: mã `KH-0001` tự cấp, tên (không trùng, so không dấu), nhóm, loại (doanh nghiệp / cá nhân), địa chỉ, SĐT, email, mã số thuế, nhiều người liên hệ (một người chính), ghi chú, **tên khác trên phiếu cũ** (các cách viết đã gõ ở Sửa chữa, Hạng mục nhỏ… — dùng để gắn phiếu cũ vào khách hàng).

Thẻ: Khách hàng · Chưa có nhóm · Thiếu SĐT / liên hệ · Thiếu địa chỉ · Ngừng hợp tác (bấm để lọc). Thanh lọc: tìm (mã, tên, tên khác, SĐT, người liên hệ, địa chỉ), Nhóm, Loại, Trạng thái. Chọn nhiều dòng → Đổi nhóm · Gộp thành một (bản giữ lại nhận tên, liên hệ, ghi chú của các bản kia) · Xóa. Nút **Nhóm khách hàng** (tên, màu nhãn, thứ tự; xóa nhóm giữ khách hàng), **Nhập Excel** (xem trước từng dòng rồi mới nhập; nhận cả file danh sách nháp có cột «Gộp vào mã KH» / «Bỏ»), Xuất Excel. Quyền: module `customers` (vai trò lưu trước đó lấy theo quyền Công trình bảo trì).

**Gắn khách hàng vào công trình và việc**: Công trình bảo trì, Sửa chữa, Hạng mục nhỏ, Dự án, Bảo hành có ô **Khách hàng** (chọn khách hàng → tự điền công trình, địa chỉ, người liên hệ, SĐT còn trống; «+ Thêm khách hàng» ngay trong ô). Sự cố và Bảo trì theo khách hàng của công trình (hiện trong chi tiết). Phiếu lưu mà chưa chọn khách hàng được tự gắn khi tên công trình trùng tên / tên khác của đúng một khách hàng. Trang Khách hàng: cột «Công trình · việc», trong chi tiết chọn công trình bảo trì của khách hàng; nút **Gắn phiếu cũ** liệt kê bản ghi chưa gắn (gộp theo tên, có gợi ý) + «Tự gắn theo tên». Sau khi deploy chạy `python manage.py link_customers --apply` để gắn dữ liệu cũ.

**Công trình của khách hàng** (2026-12-03): mỗi công trình (cửa hàng, chi nhánh, kho…) có địa chỉ và **người liên hệ tại công trình** riêng; khách hàng giữ thông tin cấp công ty. Công trình không có hợp đồng bảo trì là «Công trình khách hàng» — không hiện trên cây Công trình bảo trì, quản lý ở trang chi tiết khách hàng → tab **Công trình** (Thêm công trình, Sửa, «Tạo công trình» cho tên chỉ ghi trên phiếu). Form Sửa chữa, Hạng mục nhỏ, Dự án: ô **Công trình** gợi ý theo danh mục — chọn công trình thì địa chỉ, người liên hệ, SĐT và **khách hàng tự lấy theo công trình**; tên chưa có thì «Thêm vào danh mục». Sửa chữa khách lẻ mang máy tới công ty không cần công trình, chọn khách hàng trực tiếp. Đổi khách hàng của một công trình thì mọi phiếu của công trình đổi theo. Sau khi deploy chạy `python manage.py link_sites --create --apply` (bỏ `--apply` để chạy thử) để gắn phiếu cũ vào công trình.

Đang làm tiếp: lọc theo khách hàng ở các trang việc, mã sửa chữa `SC-…-YY-STT`.

### Quản lý bảo trì

Mọi số tới hạn / quá hạn của menu (và của Dashboard) lấy **Ngày bắt đầu đợt trên kế hoạch làm ngày đến hạn** (đợt sau = ngày làm đợt trước + chu kỳ): *Quá hạn* = đã qua ngày đó mà đợt chưa làm; *Tới hạn* = còn ≤ 20 ngày; Quá hạn tách hai nhóm: *chưa điều phối* và *đã lên lịch* (có việc trên Điều phối nhưng ngày làm sau ngày đến hạn); *Đang làm* = việc đã bắt đầu, chưa xong. Hợp đồng *Sắp hết hạn* = còn ≤ 60 ngày. Các trang dùng chung một service nên số luôn khớp nhau.

**Tổng quan** (`/maintenance/overview`): thẻ Quá hạn / Tới hạn / Đang bảo trì / Hoàn thành kỳ (kèm tỉ lệ đúng hạn) / Đợt xong thiếu biên bản / HĐ cần gia hạn / Công trình; bảng "Công trình cần xử lý" (Quá hạn, Tới hạn, 30 ngày tới — có người phụ trách hoặc "Chưa điều phối"); gợi ý việc cần làm; biểu đồ lịch bảo trì theo tháng (bấm cột để xem tháng); phân bố trạng thái; bảng theo hệ thống và theo khu vực; hợp đồng sắp / đã hết hạn; đợt xong thiếu biên bản. Năm / tháng áp dụng cho số đợt và biểu đồ.

**Công Trình Bảo Trì** (`/buildings/list`): khung chia đôi, cột trái là cây danh mục → khu vực. Thẻ tình trạng (Quá hạn, Tới hạn, Đang bảo trì, HĐ hết / sắp hết hạn, Có sự cố đang mở) bấm để lọc công trình trên mọi khu vực (`?health=`). Danh sách có cột Bảo trì (trạng thái + đợt cần chú ý), Hệ thống (số hệ thống, hệ thống chưa có HĐ), Hợp đồng đến. Chi tiết công trình: thiết bị, sự cố đang mở, biên bản trong năm, hợp đồng, và bảng bảo trì theo từng hệ thống (đợt hiện tại, khung đợt, làm gần nhất, người phụ trách); nút Kế hoạch mở tab Đợt bảo trì lọc theo công trình.

**Thiết bị bảo trì** (`/equipment`): thẻ tổng thiết bị, công trình đã khai báo, hệ thống có HĐ nhưng chưa khai báo thiết bị, lỗi / đang bảo trì, còn bảo hành. Tab Danh sách thiết bị (bộ lọc, xuất báo cáo), tab **Theo công trình** (ma trận công trình × hệ thống: số lượng, ô "Thiếu" khi có HĐ mà chưa có thiết bị; bấm ô để mở danh sách đã lọc), tab Hệ thống.

**Ảnh thiết bị**: mỗi thiết bị tối đa 5 ảnh, mỗi ảnh một nhãn (Tổng thể · Tem nhãn / serial · Vị trí lắp đặt · Khác). Thêm ở form Thêm / Sửa (thêm mới = ảnh tải lên khi Lưu) hoặc ở Chi tiết thiết bị; danh sách hiện ảnh đại diện, chi tiết việc Bảo trì / Sự cố / Sửa chữa trên Bảng công việc hiện ảnh trong khối Thiết bị. Thêm / đổi nhãn = quyền Sửa Thiết bị; xóa = quyền Xóa Thiết bị hoặc người tải ảnh trong 24 giờ. API: `GET/POST equipment/<id>/photos/`, `PATCH/DELETE equipment/<id>/photos/<pid>/`, `GET equipment/<id>/photos/<pid>/file/?variant=thumb`.

**Kế hoạch bảo trì** (`/maintenance` và `/maintenance/projects`), năm tab:

| Tab | Việc làm |
|-----|----------|
| Thời hạn hợp đồng | Công trình theo hạn hợp đồng (Đang hoạt động / Sắp hết hạn / Hết hạn / Đã gia hạn / Ngừng), gia hạn HĐ |
| Đợt bảo trì | Các đợt trong năm; đợt chưa làm hiện "Quá N ngày" / "Còn N ngày" so với Ngày bắt đầu đợt |
| Bảo trì tới hạn | Đợt đến hạn trong ≤ 7 / 8–14 / 15–20 ngày; lên lịch điều phối, xem các đợt |
| Bảo trì quá hạn | Đợt đã qua ngày bắt đầu mà chưa làm: Chưa điều phối / Đã lên lịch (trễ), ≤ 7 / 8–30 / > 30 ngày; cột Lịch / phụ trách |
| Chu kỳ | Chu kỳ theo số tháng (ví dụ 3, 4, 6) |

"Lên lịch điều phối" mở form Điều phối bảo trì đã chọn sẵn công trình, hệ thống, đợt (`/assignments/add?create=1&building=&system_type=&dot=`). Cache Redis và service `plan-cache-warmer` giữ danh sách kế hoạch nóng.

**Biên bản bảo trì** (`/maintenance/reports`): thẻ biên bản đã tải, tỉ lệ đợt xong có biên bản, đợt xong thiếu biên bản. Hai chế độ: Biên bản đã tải (danh sách, xem, sửa, xuất) và **Đợt xong thiếu biên bản** (`?missing=1`) với nút "Tải biên bản" điền sẵn công trình / hệ thống / đợt.

**Lịch sử bảo trì** (`/maintenance/history`, kèm `/:id`): chưa chọn công trình thì hiện tổng hợp năm (đợt đã làm, tỉ lệ trong khung, làm trễ / sớm, theo công trình, theo người phụ trách). Chọn công trình → dòng thời gian từng hệ thống theo kỳ hợp đồng. Đúng hạn / Trễ / Sớm so ngày làm với khung đợt chuẩn của hợp đồng (bắt đầu HĐ + chu kỳ × số đợt); đợt trước làm trễ thì khung các đợt sau tính lại từ ngày làm đợt trước, nên phần trễ chỉ tính một lần.

### Công Trình Bảo Hành — `/maintenance/warranty-projects`

Menu cấp một, nằm giữa **Quản lý bảo trì** và **Bảo trì & Sửa chữa**.

Bảng tiến độ bảo hành: còn bảo hành, sắp hết (30 ngày), hết bảo hành, chưa bắt đầu. Thời hạn chọn 6–36 tháng hoặc số tháng tùy ý (1–120). Dòng có nguồn mở lại tài liệu dự án hoặc hạng mục nhỏ đã chuyển sang.

### Bảo trì & Sửa chữa

**Tổng quan** (`/incidents-repairs/overview`): thẻ việc tồn đọng (bảo trì quá hạn chưa điều phối, sự cố đang mở / quá hạn, sửa chữa đang mở / quá hẹn, doanh thu kỳ), **Việc đang mở** (đợt cần điều phối, sự cố và phiếu sửa chữa đang mở, quá hạn lên đầu), **Cần xử lý**, khối lượng việc theo tháng, kết quả kỳ (thời gian xử lý, tỷ lệ đúng hạn), hệ thống lặp lại sự cố, công trình nhiều sự cố, doanh thu. Thẻ và "Cần xử lý" tính mọi việc đang tồn, không theo kỳ. Mọi số bấm được, mở đúng danh sách đã lọc.

**Bảo trì** (`/assignments/add`): phân công việc bảo trì theo đợt, nhật ký, xuất báo cáo. Thẻ trên đầu trang: đợt Quá hạn / Tới hạn chưa điều phối (mở bảng **Cần điều phối**, nút **Điều phối** mở form đã điền sẵn công trình + hệ thống + đợt), việc làm hôm nay, sắp bắt đầu, đang thực hiện, quá ngày kết thúc, chưa có nhân sự. `?create=1` mở form tạo.

**Sự cố** (`/incidents`): hai cách xem — **Theo công trình** (bảng việc) và **Danh sách**. Thẻ: Đang mở, Chưa phân công, Quá hạn (quá giờ hẹn, hoặc quá thời hạn theo mức độ: Khẩn cấp 4 · Cao 8 · Trung bình 24 · Thấp 72 giờ), Mức cao, Lặp lại 90 ngày, Phát sinh / Hoàn thành trong kỳ. Cột **Hạn xử lý**. Có chuyển giao, timeline phân công, ảnh, PDF xác nhận. `?create=1` mở phiếu mới.

**Sửa chữa** (`/repairs`): hai tab trên cùng một trang.

- **Phiếu sửa chữa** — thẻ Chờ thực hiện, Đang sửa, Quá ngày hẹn, Chưa giao người, Chờ trả khách, Thu phí chưa nhập giá; cột **Hẹn xong** và **Thu phí**; phiếu, bảo hành, chi phí, ảnh trước/sau, in phiếu
- **Doanh thu** — tính theo ngày ghi nhận doanh thu (không theo ngày nhận phiếu). Lọc năm / tháng; thẻ doanh thu, số phiếu, so cùng kỳ năm trước, doanh thu sắp có, phiếu thu phí chưa nhập giá; biểu đồ 12 tháng, top công trình, theo nơi sửa. Module quyền `repairs_revenue` riêng, không có mục sidebar

### Quản lý Nhân sự

Nhóm menu dành cho quản trị và vai trò được cấp (mặc định `admin`, `manager`, `hr`).

**Tổng quan** (`/hr/overview`): chế độ ngày hoặc tháng. Thẻ số liệu (đang làm việc, đi làm, nghỉ phép, kỹ thuật ngoài công trình / văn phòng, Đội ngoài, nghỉ việc trong tháng) bấm được để mở trang nguồn. Khối **Cần xử lý**: đơn nghỉ chờ duyệt, bảng công tháng chưa khởi tạo, hợp đồng hết hạn ≤ 30 ngày, thử việc sắp kết thúc, kỹ thuật chưa liên kết Telegram, nhân viên chưa có phòng ban. Phòng Kỹ thuật theo ngày (ngoài công trình / văn phòng / nghỉ phép), Đội ngoài, nhân sự theo phòng ban; chế độ tháng có biểu đồ từng ngày (bấm một cột để xem ngày đó). Trung bình tháng chỉ tính ngày làm việc đã qua (bỏ Chủ nhật, ngày lễ).

**Nhân viên** (`/hr`): ba tab — **Nhân viên**, **Đội ngoài**, **Phòng ban**. Thẻ số liệu là bộ lọc nhanh (đang làm, thử việc, hợp đồng sắp hết hạn, chưa liên kết Telegram, tạm ngưng, đã nghỉ việc); mặc định ẩn người đã nghỉ việc. Cột hợp đồng tô màu khi sắp / đã hết hạn. Thêm, sửa, xác nhận nghỉ việc, khôi phục.

**Quy trình OT** (đặc tả OT v1.0): mỗi lần tăng ca là một **phiếu OT** với nguồn — **A** lập trên lưới phân công (ô Tăng ca: 🌙 góc ô / chuột phải / giữ ngón tay; «Áp mẫu OT»; Đã duyệt trước), **B1** «⚡ Xử lý ngay» trên Sự cố / Sửa chữa lúc ngoài giờ (duyệt sau), **B2** «⏱ Cần ở lại» (bot nhắc 30 phút trước giờ tan cho việc đang làm có cập nhật hôm nay) hoặc người phụ trách «Xin tăng ca» (Sự cố duyệt sau, loại khác Chờ duyệt), **B3** quản lý «Yêu cầu tăng ca» (Đã duyệt trước). Thực hiện: một nút theo bước trên thẻ việc (bot + web) — 📍 Bắt đầu – gửi ảnh → 🏁 Xong việc – gửi ảnh → ✅ Xác nhận; chỉ bắt đầu được ngoài giờ hành chính và không sớm hơn giờ dự kiến − dung sai; ảnh phải chụp mới (bot từ chối ảnh chuyển tiếp / gửi dạng file); thành viên bấm 👍 Có mặt. Giờ = giờ máy chủ nhận ảnh; tính theo Cài đặt OT (ngưỡng B2, tối thiểu gọi ra, làm tròn, giờ đêm). Phiếu 0 phút ngoài giờ tự hủy. Quản lý nhận tin xin duyệt, tóm tắt 07:30 (Duyệt tất cả), nhắc duyệt / chuyển cấp trên; người duyệt liên kết Telegram ở hồ sơ nhân viên vẫn nhận tin.

**Duyệt OT** (`/hr/ot-review`, quyền `ot_review` Xem · Duyệt — vai trò cũ theo quyền Chấm công): chọn tháng; lọc Quản lý xem lại / Xin OT chờ duyệt / Chưa duyệt / Tất cả; mỗi dòng có ảnh Bắt đầu / Kết thúc, nhật ký, Duyệt phiếu / Từ chối / Chỉnh giờ (bắt buộc lý do); **chọn nhiều → Duyệt đã chọn** (dòng không duyệt được báo lý do).

**Cài đặt OT** (`/hr/ot-settings`): thẻ **Bật ghi nhận OT & phạm vi áp dụng** (bật / tắt, loại ngày được bắt đầu OT, người phụ trách áp dụng, nhắc trong phiên); giờ hành chính T2–T6 / T7, nghỉ trưa, giờ đêm, nhắc việc, ngưỡng và mức tối thiểu tính giờ, duyệt, kiểm soát; hệ số lương (quyền «Sửa hệ số lương» riêng, mặc định Nhân sự); lịch ngày lễ dùng chung với Chấm công (sao chép từ năm trước). Mỗi lần lưu là một bản có «Áp dụng từ ngày» — phiếu OT tính theo bản hiệu lực ở ngày bắt đầu; có lịch sử thay đổi. Giờ hành chính ở đây là nguồn duy nhất cho Lịch công tác.

**Công tác phí** (`/hr/travel-allowance`, quyền `travel_allowance` Xem · Sửa km · Sửa cài đặt; mặc định admin, manager, hr): 3 tab. **Phiếu công tác** = mẫu «Phiếu công tác tuần» theo tuần / tháng, Kỹ thuật / Đội ngoài: mỗi ngày dựng lộ trình từ Lịch công tác (Cty → công trình theo thứ tự ca → Cty), ra km, tiền xăng, PC công trình, PC cơm trưa, công tác tỉnh, giờ ngoài giờ NT / CN; chặng chưa có km báo «Thiếu km»; ✎ sửa km một ngày (bắt buộc lý do, vd. trưa về công ty rồi chiều đi lại); Xuất Excel / PDF / In. **Bảng km công trình** = cách đi (Xe máy TP.HCM / Xe máy ngoài TP.HCM / Công tác tỉnh) + km một chiều từ công ty, km giữa hai công trình (nhập một lần, dùng lại). **Cài đặt công tác phí** = mức tiền theo bản «Áp dụng từ» (PC công trình buổi / ngày, cơm trưa + km tối thiểu, km / lít + giá xăng, công tác tỉnh / ngày, Chủ nhật), có lịch sử.

**Chấm công** (`/hr/attendance`): chọn tháng một lần cho cả trang; thẻ số liệu (NV chấm công, ngày công chuẩn, tổng công, ngày nghỉ phép, đơn chờ duyệt, giờ OT, nghỉ việc trong tháng) bấm để mở tab.

| Tab | Nội dung |
|-----|----------|
| Bảng chấm công | Ma trận ngày: đi làm (V), nghỉ sáng (S), nghỉ chiều (C), nghỉ phép cả ngày (X). Cảnh báo khi tháng chưa khởi tạo |
| Nghỉ phép | Đơn có ngày nghỉ trong tháng; duyệt / từ chối / hủy đơn (ô công đồng bộ theo). Không cho trùng đơn |
| Ngày lễ | Lịch nghỉ lễ; xóa ngày lễ ở tháng đã khởi tạo thì ô N được tạo lại |
| Ngoài giờ (OT) | Bảng OT theo người: ngày thường / ngày nghỉ / ngày lễ / đêm / giờ bù tối thiểu, chờ duyệt; dòng từ phiếu OT và từ Lịch công tác (chỉnh tay có khóa); Xuất Excel / PDF. Nút sang Duyệt OT và Cài đặt OT |
| Nghỉ việc | Nhân sự nghỉ trong tháng / tất cả |

API tóm tắt tháng: `GET /api/hr/timesheets/summary/?year=&month=`.

**Lịch công tác** (`/reports/employee` và các URL `/reports/*` còn lại): gom lịch từ bảo trì, sự cố, sửa chữa, hạng mục nhỏ và dự án.

Hai tab: **Lịch công tác** (khoảng ngày nhanh Hôm nay / Ngày mai / 7 ngày tới / Tuần này / 7 ngày qua / Tháng này hoặc tự chọn; xem dạng **Thẻ** hoặc **Danh sách**) và **Thống kê KPI** (`?view=stats`).

Thống kê KPI (cần quyền xem Lịch công tác):

- Nhóm: Kỹ thuật / Đội ngoài
- Nguồn: Dự án, Hạng mục nhỏ, Sửa chữa, Sự cố, Bảo trì
- Vai trò: người phụ trách / nhân sự thực hiện
- Metric: lượt việc, số người phụ trách, số người thực hiện, số site, KPI trung bình (số người theo xếp loại)
- KPI 0–100 mỗi người: ngày công (30) + khối lượng thực hiện (40: công TH = số ngày làm mỗi việc, tối thiểu 1 ca = nửa ngày, × hệ số loại việc) + trách nhiệm phụ trách (10: công điều phối đội; người chỉ thực hiện tối đa 90, vẫn loại A) + hoàn thành việc đến hạn (20: từng phiếu / Công việc có hạn trong kỳ, dự án theo hạn của từng Công việc nên việc dài chưa tới hạn không bị trừ, tỉ lệ theo ngày công); xếp loại A/B/C/D; di chuột vào điểm để xem chi tiết, nút **Cách tính KPI** giải thích công thức. Nghỉ phép không bị trừ điểm; lịch tương lai không cộng điểm. Người phụ trách chỉ được cộng điểm phụ trách khi điều phối người khác (tự làm một mình chỉ tính phần thực hiện). Kỳ dưới 5 ngày công không chấm điểm
- Tài khoản đăng nhập tính theo hồ sơ nhân viên đã liên kết (không gộp theo họ tên)
- Drawer chi tiết và timeline; xuất báo cáo

API: `GET /api/work-schedule/staff-assignment-stats/` và `…/details/`.

**KPI** (`/hr/kpi`) tạm ẩn trên menu và route, chờ phát triển. Module `hr_kpi` vẫn nằm trong ma trận quyền.

### Quản lý vật tư — `/materials`

Thanh công cụ: **Xuất kho**, **Nhận trả**, Thêm thiết bị / loại. Thẻ số liệu (bấm để lọc): Tổng, Sẵn trong kho, Đang cho mượn, Quá hạn trả, Cần xử lý (đang sửa / chờ thay).

| Tab | Nội dung |
|-----|----------|
| Kho thiết bị | Cây loại → thiết bị, vị trí, người giữ. Chọn nhiều dòng để xuất chung một phiếu, nhận trả một lần, xóa |
| Đang mượn | Thiết bị đang ở ngoài, gom theo người mượn; lọc Quá hạn; nhận trả theo người hoặc từng thiết bị, chuyển |
| Phiếu mượn / trả | Phiếu mượn (PM) và phiếu trả (PT), mặc định 3 tháng gần nhất; in phiếu, nhận trả phần còn lại |

Phiếu mượn là nguồn sự thật: nơi dùng và hạn trả chỉ đổi khi thủ kho **Chuyển** hoặc **Gia hạn** (có nhật ký phiếu). Khi việc trên phiếu đã xong mà chưa trả, thiết bị hiện trong nhóm **Cần thu hồi** (cùng quá hạn, người giữ đã nghỉ); nếu lịch hôm nay của người giữ ở nơi khác phiếu, bảng hiện "Theo lịch hôm nay: …". Loại vật tư có cờ **Để tại công trình** (thang, giàn giáo…) để phiếu tự cố định tại công trình.

Khi nhận trả, mỗi thiết bị chọn một kết quả: Tốt · Khá · Hư hỏng (tự lập phiếu Sửa chữa) · Hỏng chờ thay thế. Thiết bị xuất cho phiếu sửa chữa có trạng thái riêng **Đang cấp sửa chữa** (không lẫn với thiết bị hỏng).

Khi bot Telegram đang bật và công tắc **Mượn / trả vật tư** (trang Telegram, mục Tin tức thì) bật, người mượn nhận tin xác nhận lúc xuất kho, lúc trả (kèm thiết bị còn đang mượn) và lúc chuyển (người giữ mới và cũ).

Thủ kho (`warehouse_keeper`) vào thẳng trang này sau đăng nhập.

### Sự kiện & Thiệp mời — `/events`

Thiệp mời online cho Tất niên, Team building, Sinh nhật công ty, Gala, tiệc mini. Quyền module **Sự kiện** (mặc định Admin, Quản lý, HR).

- **Danh sách sự kiện** → bấm để mở. Mỗi sự kiện có công tắc **Bật / Tắt** (tắt = link ngừng hoạt động ngay), nút **Xem thử** (cả khi đang tắt: thiệp đang mở / trước ngày mở / trang cảm ơn) và **Link chung**.
- **Khách mời**: thẻ số liệu bấm để lọc (Đã mời · Đã xem thiệp · Tham dự · Không tham dự · Chưa trả lời · Đã check-in), thêm khách ngoài (danh xưng, chức vụ, công ty, nhóm, số bàn) hoặc **Thêm nhân sự** (chọn người / phòng ban / tất cả hồ sơ đang làm). Mỗi khách có **link + mã QR riêng**: copy gửi Zalo / email hoặc in lên thiệp; check-in tay; sửa phản hồi thay khách.
- **Gửi thiệp** (GĐ2): **Gửi Telegram** cho nhân sự nội bộ (tất cả / theo phòng ban / các dòng đang chọn; xem trước ai nhận được, ai chưa liên kết Telegram); khách ngoài dùng **Copy lời mời** (đoạn tin có link riêng, dán Zalo / email) và tự đánh dấu «Gửi tay». Cột «Đã gửi» cho biết kênh, giờ, lỗi. **Nhắc N người** chưa xác nhận; **Cài đặt gửi & nhắc**: nhắc tự động trước hạn xác nhận / trước sự kiện (số ngày), người nhận báo cáo phản hồi qua Telegram (mặc định người tạo + HR), tóm tắt mỗi sáng 07:30. **Nhập khách từ Excel** (file mẫu, kiểm tra trước khi nhập) và **Xuất Excel** danh sách kèm phản hồi, số người, món ăn, check-in.
- **In thiệp**: menu «Thêm» → In thiệp — khách đang chọn / theo nhóm / đã xác nhận / tất cả, khổ A5 hoặc 10×20 cm, nền theo mẫu hoặc nền trắng, tùy chọn lề xén 3 mm + dấu cắt cho nhà in; mỗi khách một trang có QR riêng (In / Lưu PDF).
- **Check-in** (tab riêng): quét QR trên thiệp bằng camera điện thoại (cần https) hoặc tìm tên; hiện tên, số bàn, người đi cùng, cảnh báo quét trùng; khách VIP vào → báo Telegram ban tổ chức.
- **Ảnh nền** (tab Giao diện & hiệu lực): tải ảnh riêng cho sự kiện + độ tối lớp phủ; không có ảnh = nền mặc định của mẫu.
- **Sau sự kiện**: khi hết hiệu lực, link thành trang cảm ơn — lời cảm ơn (theo tên nếu khách đã check-in), album ảnh tải lên (tối đa 40) và nút link album Google Photos / Drive.
- **Mẫu của công ty**: «⋯ → Lưu làm mẫu của công ty» (khung, màu, nội dung, ảnh nền); «Tạo sự kiện → Bắt đầu từ» để dùng lại; quản lý ở nút «Mẫu của công ty» trên danh sách sự kiện.
- **Nội dung thiệp**: phần đầu, lời mời, thông tin sự kiện, chương trình, hành trình nhiều ngày, đồ cần mang, các mốc năm, số liệu «Nhìn lại năm», câu hỏi xác nhận tham dự (số người đi cùng, ăn chay, size áo, điểm đón), lời nhắn trước ngày mở và trang cảm ơn.
- **Giao diện & hiệu lực**: 40 mẫu, mỗi loại 10 — Tất niên, Team building (biển, núi, rừng…), Sinh nhật công ty, Gala & tiệc khác (tri ân, khai trương, đêm nhạc, tiệc vườn…); card «Mẫu thiệp» hiện ảnh thu nhỏ thật của từng mẫu bằng nội dung sự kiện, lọc theo nhãn (Trang trọng, Vui tươi, Biển, Núi, Tết, Nền sáng…), chọn bảng màu ngay trên mẫu, «Xem lớn» chưa cần lưu × bảng màu, hiệu ứng Mạnh / Nhẹ / Tắt, bật / tắt từng khối, thời gian **Mở từ … Hết hiệu lực** (trước = «Thiệp sẽ mở vào…», sau = trang cảm ơn), đường dẫn link chung.

Thiệp công khai nằm ở tên miền riêng **`sukien.giabaosecurity.vn`** (tên cũ `thiepmoi.giabaosecurity.vn` vẫn mở được) (`INVITE_PUBLIC_BASE_URL`): link chung `/<đường-dẫn>` (chỉ xem), link riêng `/<mã 10 ký tự>` (chào theo tên, xác nhận tham dự, QR check-in). Tên miền này chỉ mở trang thiệp + API thiệp, không truy cập được app quản lý (xem «Tên miền sự kiện» ở phần Vận hành).

### Thông báo nghỉ lễ & sự kiện — `/announcements`

Poster thông báo ngày nghỉ lễ và sự kiện trong năm, gửi nhân viên và khách hàng. Quyền module **Thông báo** (mặc định Admin, Quản lý, HR).

- **Lịch năm** (chọn năm): mỗi dịp một thẻ — Tết Dương lịch, Tết Nguyên đán, Giỗ Tổ Hùng Vương, 30/4 – 1/5, 27/7, Quốc khánh 2/9, Ngày Văn hóa Việt Nam 24/11 — với ngày (kèm âm lịch), kỳ nghỉ dự kiến, ngày đi làm lại, số ngày còn lại và thông báo đã tạo (Nháp / Đã chốt). Mục **Team Building & thông báo khác** cho chuyến team building hằng năm và chủ đề tự do («Thêm thông báo»).
- **Ngày nghỉ tự điền**: lấy từ mục Ngày lễ của Chấm công; năm chưa khai báo thì theo Điều 112 Bộ luật Lao động 2019 (kèm nghỉ bù khi ngày lễ trùng ngày nghỉ tuần) và nhắc HR khai báo. Kỳ nghỉ tự nối với ngày nghỉ hằng tuần liền kề; ngày đi làm lại tự tính (sửa tay được). 27/7 và 24/11 (khi chưa khai báo nghỉ) là thông báo dạng tri ân / lời chúc.
- **Trình soạn**: xem trước poster, chuyển **Gửi nhân viên** (ngày đi làm lại, người trực sự cố) / **Gửi khách hàng** (hotline trực 24/7, lời chúc); sửa tiêu đề, lời gửi, lời chúc, ghi chú, người trực, hotline, điểm đến (Team Building). Chọn mẫu bằng ảnh thu nhỏ thật: mỗi dịp 5 mẫu riêng (Tết Dương lịch, Tết Nguyên đán, Giỗ Tổ, 30/4 – 1/5, 27/7, 2/9, 24/11, Team Building), 3 mẫu «Ảnh nền» và 3 mẫu chung có màu theo dịp.
- **Ảnh nền**: tải ảnh riêng (PNG / JPG / WEBP ≤ 10 MB) + chỉnh độ tối lớp phủ, dùng với 3 mẫu «Ảnh nền».
- **Mẫu của công ty**: lưu mẫu poster, lời gửi, lời chúc, hotline, người trực, ảnh nền của một thông báo để dùng lại (cho dịp đó hoặc mọi dịp); khi tạo thông báo, ô **Bắt đầu từ** chọn mẫu của công ty hoặc **thông báo cùng dịp năm trước**. Quản lý ở nút «Mẫu của công ty».
- **Gửi & chia sẻ**: **Gửi Telegram** cho nhân viên (tất cả / theo phòng ban / chọn người; xem trước ai nhận được, ai chưa liên kết; gửi lại) — mỗi người nhận ảnh poster bản nhân viên kèm ngày nghỉ, ngày đi làm lại, người trực; xem trạng thái từng người. **Link công khai cho khách** `sukien…/tb/<mã>` (bật / tắt; trang có ảnh poster bản khách hàng, hotline bấm gọi, nút tải ảnh; dán vào Zalo / Facebook hiện ảnh xem trước) và **Copy lời nhắn cho khách**. Ảnh trên link / Telegram tự cập nhật sau mỗi lần Lưu.
- **Trang Hôm nay**: thông báo «Đã chốt» hiện thành dải dưới lời chào từ 10 ngày trước kỳ nghỉ tới hết ngày nghỉ cuối (mọi người dùng; nút Xem poster, ẩn từng thông báo). **Trang Đăng nhập**: khi chủ đề ngày lễ đang chạy và dịp đó có thông báo «Đã chốt», lời chào lấy lời chúc của thông báo kèm một dòng lịch nghỉ.
- **Nhắc HR**: khoảng 14 ngày và 5 ngày trước mỗi dịp có ngày nghỉ, nếu chưa có thông báo «Đã chốt», bot Telegram nhắc người có quyền tạo thông báo.
- **Xuất**: ảnh JPG dọc 1080×1350, vuông 1080×1080, story 1080×1920 (điện thoại mở bảng Chia sẻ để gửi Zalo), hoặc In / lưu PDF khổ A4 — cho cả hai bản.

### Tài nguyên

Ba thư viện file dùng chung một màn hình (`ResourcesPage`), khác phạm vi lọc. Route và mã module giữ như cũ, chỉ đổi tên hiển thị:

| Trang | Route | Nội dung | Xếp theo |
|-------|-------|----------|----------|
| Hướng dẫn vận hành | `/resources/operation` | Sách hướng dẫn cài đặt, sử dụng, vận hành thiết bị | Hệ thống + hãng |
| Tài liệu kỹ thuật (trước là "Tài liệu hệ thống") | `/resources/system-info` | Datasheet, catalogue, chứng chỉ CO/CQ | Hệ thống + hãng |
| Hồ sơ công trình (trước là "Tài liệu theo công trình") | `/resources/technical` | Bản vẽ, hồ sơ hoàn công, sơ đồ đấu nối | Công trình + hệ thống |

Thanh công cụ chuẩn (Thêm tài liệu, tìm kiếm · Bộ lọc, Làm mới), thao tác dòng Xem / Tải / Sửa / Xóa. File nhận PDF, Word, Excel, JPG, PNG (≤ 25 MB, kiểm tra chữ ký file). Khi sửa đổi được tên, ghi chú và **phân loại** (hệ thống / hãng / công trình — cùng luật lúc tải lên), không đổi được file. Mở form tạo qua `?create=1`; đang lọc theo hệ thống / hãng / công trình nào thì form điền sẵn.

**Tài khoản thiết bị** (`/resources/system-config`, trước là "Quản lý cấu hình hệ thống"): IP / tên miền, port, tên đăng nhập và mật khẩu của đầu ghi, switch, tủ báo cháy… theo công trình + hệ thống. Mật khẩu lưu mã hóa (`secret_box`) và **không có trong API danh sách** (chỉ `has_password`): bấm con mắt gọi `POST system-device-configs/<id>/reveal/` (ghi log máy chủ), tự che lại sau 60 giây. Sao chép một dòng lấy mật khẩu qua cùng API. Xuất Excel / PDF mặc định không có mật khẩu; "Excel kèm mật khẩu" (`?with_secrets=1`) chỉ cho người có quyền sửa (403 nếu không).

**Công cụ kỹ thuật** (`/resources/tools`): tính trên trình duyệt, không ghi database. Thông số nhập giữ trong phiên đăng nhập.

| Tab | Việc tính |
|-----|-----------|
| Mạng IP | IPv4 / IPv6, chia đều, VLSM. Lớp theo octet đầu; nhận diện riêng tư, APIPA 169.254, CGNAT 100.64, loopback, multicast. /31, /32 theo RFC 3021; khi chia mạng LAN nhỏ nhất /30, số host đã gồm gateway. IPv6 rút gọn theo RFC 5952 |
| UPS & ắc quy | Cỡ UPS = lớn nhất của tổng VA, W ÷ hệ số UPS, đỉnh khởi động motor ÷ 1,3; cộng % chừa rồi làm tròn lên cỡ máy có bán. Giờ chạy theo Peukert (Ah ghi theo C20; AGM k = 1,2), có % dung lượng còn lại của bình, cảnh báo dòng xả > 1C |
| Tính sụt áp | TCVN 7447-5-52:2010 (IEC 60364-5-52) phụ lục G: ΔU = b × (ρ/S·cosφ + x·sinφ) × L × I (b = 2 một pha / DC, √3 ba pha), ρ theo nhiệt độ ruột 70 °C PVC / 90 °C XLPE, x = 0,08 Ω/km. Nhập dòng (A) hoặc công suất (kW) + cosφ, Cu / Al, tiết diện 0,5–400 mm², số sợi song song. Giới hạn bảng G.52.1: lưới công cộng 3 % chiếu sáng / 5 % khác, trạm riêng 6 % / 8 %, +0,005 %/m sau 100 m (≤ 0,5 %). Ra: ΔU, % , điện áp cuối, tiết diện nhỏ nhất đạt, chiều dài tối đa, tổn hao, bảng so sánh tiết diện, PDF |
| Điện năng & tiền điện | kWh = số lượng × W × giờ × ngày ÷ 1000 (danh sách thiết bị, có mẫu thiết bị thông dụng) hoặc nhập số kWh. Biểu giá QĐ 2892/QĐ-BCT từ 01/11/2026: sinh hoạt 5 bậc (× số hộ dùng chung), kinh doanh / sản xuất 3 khung giờ (QĐ 963/QĐ-BCT; chia điện năng theo khung giờ dùng của thiết bị), HCSN một giá, hoặc tự nhập giá. VAT 8 % / 10 %. Sửa giá ở `electricityMath.js` (`TIERS`, `TARIFFS`) |
| Băng thông & lưu trữ | Camera (bitrate gợi ý theo độ phân giải / H.264 / H.265 / H.265+ — H.265+ tính ổ cứng theo bitrate trung bình ≈ ½ H.265, tính mạng theo đỉnh = trần H.265 → Mbps về đầu ghi, uplink, TB và số ổ cứng, +10% dự phòng), đổi đơn vị (thập phân và KiB/MiB/GiB), thời gian tải (lý thuyết và thực tế ≈ 90%), website, hosting |
| Tính VAT | Xuôi và ngược, làm tròn về đồng, đọc số thành chữ. 8% theo NQ 204/2025/QH15 đến 31/12/2026 |
| Tạo mật khẩu | `crypto.getRandomValues`, mẫu Tài khoản / Thiết bị / Wi-Fi, ký tự đặc biệt cơ bản cho thiết bị, tạo 1–20 mật khẩu. Không có xuất PDF (không in mật khẩu ra file) |

Mục này không có module quyền riêng. Menu hiện khi user xem được ít nhất một trong: Hướng dẫn vận hành, Tài liệu kỹ thuật, Hồ sơ công trình.

**Chuyển đổi tài liệu** (`/resources/pdf-convert`, trước 2026-11-20 là tab «PDF sang Word / Excel» của Công cụ kỹ thuật): Một ô nhận **PDF, Word (.docx), Excel (.xlsx)**. PDF → Word (`pdf2docx`) hoặc Excel (`pdfplumber`; mỗi trang một sheet hoặc gộp). PDF scan / ảnh chụp: OCR **Gemini layout** (≤ 30 trang — giữ bảng có ô gộp, hàng tiêu đề, căn lề, chèn lại logo / chữ ký / con dấu; cần API key) hoặc **Tesseract** (≤ 60 trang, nhanh). Word / Excel có sẵn → **dịch** giữ định dạng (chữ đậm / nghiêng trong câu, bảng, header / footer; Excel giữ công thức, số, ô gộp). Tùy chọn trang (`1, 3, 5-10`) và dịch luôn khi chuyển PDF. ≤ 30 MB, ≤ 200 trang. Hai bước: `POST /api/tools/pdf-convert/upload/` (đọc thông tin file) → `POST …/<id>/start/` (chạy nền) → poll `GET …/<id>/` → `GET …/<id>/download/`. `GET /api/tools/pdf-convert/` = file của tôi trong 1 giờ (trang hiện "File gần đây", chuyển trang rồi quay lại vẫn tải được), `DELETE …/<id>/`. `GET …/options/` trả engine OCR sẵn sàng + ngôn ngữ.

Cùng luật hiện menu với Công cụ kỹ thuật (không có module quyền riêng).

### Hệ thống

Mặc định chỉ Quản trị viên; vai trò khác vào được khi được cấp quyền trên tab Vai trò (Telegram: Xem / Sửa; Backup: tải và Google Drive cần Sửa).

| Trang | Giao diện |
|-------|-----------|
| Quản trị viên (`/users`) | Tab **Tài khoản** (đăng nhập Web UI) và **Vai trò**. Mỗi tài khoản gắn một **hồ sơ nhân viên** (cột Hồ sơ nhân viên; thẻ "Chưa liên kết hồ sơ" để lọc tài khoản còn thiếu). Người phụ trách, tin Telegram và phạm vi việc của tài khoản tính theo hồ sơ đó. Mật khẩu tối thiểu 8 ký tự, qua bộ kiểm tra độ mạnh của Django. Form vai trò mở ma trận quyền đúng cây menu. |
| Backup (`/backup`) | Tạo, tải, khôi phục file `.zip`. Lịch theo thứ trong tuần, chạy bởi `backup-cron`. |
| Log (`/log`) | Nhật ký: thời điểm, người, hành động, module, đối tượng, IP. Lọc module và hành động. Thẻ tổng sự kiện, đăng nhập, tạo, cập nhật, xóa. |
| Cấu hình máy chủ (`/system/host`) | Hostname, OS, Python, Django, uptime. Bốn thẻ: CPU, RAM, dung lượng database, file đính kèm. Bảng dung lượng theo nhóm menu (bản ghi, database, file, % ổ đĩa). Nút làm mới gọi `GET /api/system/host/?refresh=1`. Khu **Tác vụ nền**: lần chạy cuối, số lần chạy và lỗi trong 24 giờ, lịch sử, nút **Chạy ngay**, và các cảnh báo hệ thống đang mở. |
| Cài đặt (`/system/settings`) | Nhập / kiểm tra / xóa **Gemini API key** (lưu mã hóa, không bao giờ hiện lại đầy đủ) và chọn model theo việc — **dịch**, **OCR**, **Trợ lý tra cứu** (Tự động = theo hạn mức gói miễn phí: dịch và trợ lý dùng Flash-Lite 500 lượt / ngày, OCR dùng Flash 20 lượt / ngày; model bị ngừng / hết lượt / treo thì tự chuyển). Bảng hạn mức + lượt đã dùng hôm nay. Thẻ **Trợ lý tra cứu**: bật / tắt, số câu hỏi / người / ngày (mặc định 30), số lượt Gemini / ngày dành cho trợ lý (mặc định 300, chừa phần còn lại cho dịch). |
| Telegram (`/system/telegram`) | 5 tab: **Giám sát** (kết nối, tin 7 ngày, lỗi gần đây kèm cách xử lý, nhân viên chưa liên kết) · **Gửi việc** (giờ gửi, bảng loại việc × gửi tin / gửi ngay khi lưu) · **Người nhận** (phụ trách / thực hiện, vật tư, cảnh báo hệ thống, **người nhận giám sát** — nhận tin tạo mới / cập nhật / hoàn thành mọi công việc) · **Kết nối bot** (token, địa chỉ, webhook) · **Nhật ký** (lọc loại tin, kết quả, ngày, tìm kiếm). |

#### Bot Telegram

- **Liên kết nhân viên**: trong form nhân viên bấm **Liên kết Telegram**, nhân viên mở link và bấm Start. Cột **Telegram** ở trang Nhân viên cho biết đã liên kết chưa.
- **Gửi việc theo giờ**: đến giờ cài đặt, mỗi người nhận một tin gồm các việc hôm nay (hoặc ngày mai) của 5 nguồn: bảo trì, sự cố, sửa chữa, hạng mục nhỏ, dự án. Lịch không đổi thì không gửi lại.
- **Gửi ngay khi đổi phân công**: thêm người / ngày vào lưới Bảo trì, Sửa chữa, Hạng mục nhỏ, Dự án (mỗi loại có công tắc «… gửi ngay khi lưu» riêng); rút người, đổi ca khi bật «Đổi ca hoặc rút khỏi lưới».
- **Đã làm hôm nay / Ghi chú**: việc nhiều ngày có nút **🗓️ Đã làm hôm nay** (= «Đã làm ngày này» trên Bảng công việc; ngày cuối bấm Hoàn thành). Nút **📝 Ghi chú**: gửi nội dung vào chat → nối thêm vào ghi chú ngày hôm nay (mỗi dòng kèm giờ).
- **Gửi ảnh hiện trường**: người phụ trách bấm **📷 Ảnh** trên tin việc rồi gửi ảnh (một hoặc nhiều, thường hoặc dạng File) trong 10 phút → ảnh vào Bảng công việc, ngày hôm nay, giai đoạn Đang làm; chú thích ảnh = ghi chú.
- **Cập nhật việc ngay trên tin**: tin gửi người phụ trách có nút **▶️ Đang làm** → **✅ Hoàn thành** (hỏi xác nhận) cho từng việc trên Bảng công việc. **Dự án** theo tiến độ Công việc: QL dự án bấm Bắt đầu (25%) → 50% / 75% → Hoàn thành (100%), người thực hiện bấm **Đã làm hôm nay**; khi mọi Công việc xong, QL dự án được gợi ý chuyển dự án sang **Chờ nghiệm thu** (nghiệm thu vẫn trên web). Chưa bấm Đang làm thì không Hoàn thành được; việc đã Hoàn thành thì bấm lại không đổi gì. Chỉ đúng người được giao (theo chat đã liên kết) mới cập nhật được. Bật **Webhook** ở khu Kết nối bot để nút phản hồi ngay (cần địa chỉ https); khi tắt, bot nhận lượt bấm mỗi phút.
- **Tự dọn tin khi việc hoàn thành** (tab Gửi việc, lưu riêng): phiếu sang trạng thái xong (dự án: Nghiệm thu / Đóng) → bot xóa thẻ việc đã gửi người phụ trách + người thực hiện, tin phiên Ảnh / Ghi chú và ảnh / ghi chú nhân viên gửi mà máy chủ **đã lưu** (ảnh vẫn còn trên máy chủ). Bấm nút trên Telegram thì chờ 1 phút, xác nhận trên web thì dọn ngay; thẻ có nút của người phụ trách và tin ảnh chờ thêm 120 phút (còn gửi ảnh Hoàn thành bằng nút 📷). Telegram chỉ cho xóa tin trong 48 giờ: tin cũ hơn được sửa thành «✅ … đã hoàn thành» và bỏ nút. Chọn loại việc, cách dọn (Xóa / Chỉ đánh dấu), bật / tắt xóa ảnh. Không đụng tin tóm tắt nhiều việc và tin «rút khỏi phân công». Tin tạm (trả lời lượt bấm quá hạn, «👍 Có mặt» đã bấm, «Tiếp theo?» không ai bấm) tự xóa.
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

- Ma trận áp cho **mọi** vai trò, kể cả Quản lý: chỉ được làm đúng những ô đã tích, ở cả giao diện lẫn API.
- Có quyền Xem một mục = thấy toàn bộ dữ liệu mục đó. Riêng **Kỹ thuật viên** và **Quản lý dự án** chỉ thấy việc mình phụ trách hoặc được phân công.
- **Bảng công việc** có thêm ô **Xem tất cả**: tích thì thấy việc của mọi người, không tích thì chỉ thấy việc của mình (dùng cho nhân viên hiện trường, Đội ngoài).
- Ba việc luôn chỉ Quản trị viên làm được: sửa tài khoản đăng nhập (mật khẩu, vai trò), sửa quyền vai trò, khôi phục dữ liệu từ backup.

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
│       │   ├── tools/            # subnet, UPS, sụt áp, điện năng, thuế, băng thông, mật khẩu
│       │   └── SystemHost.jsx
│       ├── utils/                # api, navigationConfig, pageTitle, permissions
│       └── store/                # authStore (Zustand)
├── .github/workflows/ci.yml # CI: test backend (MySQL 8), kiểm tra migration, build frontend
├── docs/
├── nginx/
├── scripts/                 # script triển khai, VPS
├── docker-compose.yml
├── start-dev.bat / stop-dev.bat / restart.bat
└── README.md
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
| GET | `/api/dashboard/overview/` · `/dashboard/schedule-today/` | Dashboard (số liệu mọi khối theo quyền · lịch công tác hôm nay); `/dashboard/`, `/dashboard/home/` là API cũ |
| GET | `/api/bell-feed/` | Chuông thông báo |
| GET | `/api/push/config/` | Khóa công khai VAPID + nhóm nhận thông báo đẩy |
| GET / POST / DELETE | `/api/push/subscription/` | Trạng thái / bật / tắt thông báo đẩy của thiết bị này |
| POST | `/api/push/test/` | Gửi thông báo thử tới thiết bị này |
| GET / PUT | `/api/system/push/` | Cài đặt thông báo đẩy (bật toàn hệ thống, nhóm mặc định, thiết bị đã bật) |
| DELETE | `/api/system/push/devices/<id>/` | Gỡ một thiết bị |
| GET | `/api/quick-search/?q=` | Tìm nhanh Ctrl+K: mã phiếu, công trình (kèm số việc đang mở), nhân viên — theo quyền và phạm vi của người hỏi |
| GET | `/api/buildings/<id>/activity/?year=` | Tổng hợp công trình: việc đang mở + dòng thời gian theo năm (`buildings` Xem) |
| GET | `/api/system/host/` | CPU, RAM, dung lượng theo menu |
| GET | `/api/system/jobs/` · `/api/system/jobs/<job>/runs/` | Tác vụ nền và cảnh báo đang mở · lịch sử chạy |
| POST | `/api/system/jobs/<job>/run/` | Chạy tay một tác vụ (`telegram_tick`, `system_watch`, `plan_warm`) |
| GET · PUT | `/api/system/telegram/` | Cài đặt bot Telegram |
| POST | `/api/system/telegram/check/` · `send-now/` · `alert-test/` | Kiểm tra bot · gửi việc ngay · gửi thử cảnh báo |
| GET | `/api/system/telegram/logs/` | Nhật ký gửi tin (`?kind=&status=&q=&from=&to=`) |
| GET | `/api/system/telegram/health/` | Tình trạng bot (tab Giám sát) |
| GET · PUT | `/api/system/telegram/watchers/` · POST `…/test/` | Người nhận giám sát |
| GET · PUT | `/api/system/telegram/cleanup/` | Tự dọn tin khi việc hoàn thành (`is_active`, `kinds`, `mode` delete \| mark, `delete_user_media`) |
| GET · POST | `/api/system/telegram/webhook/` | Trạng thái webhook · `{action: "set" \| "delete"}` |
| POST | `/api/telegram/webhook/` | Telegram đẩy update (không JWT; chỉ nhận khi header `X-Telegram-Bot-Api-Secret-Token` đúng) |
| GET · PUT | `/api/system/settings/` | Cài đặt Gemini (`gemini_api_key` trống = giữ, `clear_gemini_key`, `gemini_model` / `gemini_ocr_model` / `gemini_chat_model` = `auto` hoặc tên model, `assistant_enabled`, `assistant_user_daily_limit`, `assistant_daily_budget`) |
| POST | `/api/system/settings/gemini-check/` | Kiểm tra Gemini API key |
| GET | `/api/assistant/status/` | Trợ lý tra cứu: bật / sẵn sàng, model, số câu còn lại, câu hỏi gợi ý (`data_assistant` Xem) |
| POST | `/api/assistant/ask/` | `{message, conversation_id?}` → 202 `{job_id, conversation_id}` (chạy nền; 6 câu / phút / người) |
| GET · POST | `/api/assistant/jobs/<id>/` · `…/cancel/` | Tiến trình / câu trả lời (`state`, `step`, `message` gồm `text`, `tables`) · dừng |
| GET · DELETE | `/api/assistant/conversation/?id=` | Tin nhắn của hội thoại (cache 24 giờ) · xóa |
| GET | `/api/assistant/results/<id>/` | Bảng đầy đủ (≤ 2000 dòng) để xuất — chỉ của chính người hỏi |
| GET | `/api/assistant/logs/` | Nhật ký trợ lý (`system_log` Xem; `?status=&q=&limit=&offset=`) |
| GET · POST | `/api/users/:id/telegram/` | Trạng thái liên kết · `{action: "link" \| "test"}` |
| GET · PUT | `/api/backup-drive/` | Cài đặt Google Drive (không trả khóa service account / refresh token) |
| POST | `/api/backup-drive/oauth/start/` · `oauth/finish/` | Kết nối tài khoản Google (OAuth Desktop app): lấy liên kết đăng nhập · dán địa chỉ trả về |
| POST | `/api/backup-drive/check/` · `sync/` · `upload/<backup_id>/` | Kiểm tra kết nối · đồng bộ ngay · đẩy một bản |
| GET · POST | `/api/backup-drive/files/` · `files/<file_id>/download/` | Bản trên Drive · tải về máy chủ |

### Tài nguyên chính (DRF router)

- `buildings/`, `equipment/`, `system-types/`, `organizations/`
- `maintenance/schedules|cycles|plans|plan-items|history|reports|logs/`
- `incidents/`, `repairs/`
- `projects/` + `project-phases|items|tasks|…|acceptances/` · `GET …/full-report/`
- `personnel/assignments|tasks|work-logs/`, `construction-works/`
- `GET construction-overview/?year=&month=` (Tổng quan công trình) · `projects/?due=` và `construction-works/?due=` (lọc cần xử lý: overdue, ending_soon, late_start, …)
- `GET incidents-repairs-overview/?year=&month=` (Tổng quan Sự cố & Sửa chữa — chỉ sự cố, sửa chữa, doanh thu) · `GET maintenance-overview/dispatch/` (trang Điều phối: đợt cần điều phối + tình trạng việc) · `?attention=` trên `incidents/`, `repairs/`, `personnel/tasks/` (thẻ cần xử lý, xem CLAUDE.md 3.7) · `repairs/revenue-summary/` (theo tháng, cùng kỳ, sắp có, chưa nhập giá)
- `GET maintenance-overview/?year=&month=` (Tổng quan bảo trì) · `maintenance-overview/buildings/` (tình trạng từng công trình) · `maintenance-overview/states/` (tab Tới hạn / Quá hạn) · `maintenance-overview/equipment-coverage/` (ma trận thiết bị) · `maintenance-overview/reports-coverage/?year=&month=` (đợt xong thiếu biên bản)
- `warranty-projects/`, `reports/`
- `staff-tasks/` (`status`, `source_id`, `closed_from`, `closed_limit`, `light`) · `…/assignees/` · `…/status/` (`completed_at` = «Hoàn thành lúc») · `…/handover/` · `…/photos/` · `…/notes/` · `…/day-done/`
- Xác nhận hoàn thành: `GET work-completion/<kind>/<id>/?completed_at=` (xem trước: giờ mặc định, lưới đổi ra sao) · `POST …/<id>/finalize/` (`rows` người làm phần kéo dài, `note`) · `GET work-completion/info/?kind=&ids=` · `GET work-completion/stats/?from=&to=&kind=` — `kind` = `maintenance|incident|repair|construction`
- `resource-files/`, `resource-brands/`, `system-device-configs/`
- `roles/`, `departments/`, `users/`
- `backups/`, `backup-schedules/`, `login-history/`, `system-logs/`, `activity-logs/`

### Nhân sự · Vật tư · Lịch công tác

- `hr/overview/`, `hr/timesheets/` (+ `summary/`, `year-to-date/`), `hr/leave-requests/`, `hr/overtime/` (+ `board/`), `hr/holidays/`, `hr/leave-balances/`, `hr/kpis/`
- OT: `hr/ot-settings/` (+ `policy/`, `pay/`), `hr/overtime-review/` (+ `<id>/approve|reject|adjust/`, `tickets/<id>/approve|reject/`, `bulk-approve/`, `settings/`, `schedule/`, `photos/<id>/`), `staff-tasks/overtime/` (+ `start/`, `stay/`, `request/`, `<id>/leave|end|cancel/`, `members/<id>/confirm/`), `ot-plan/` (+ `template/`)
- `equipment-asset-categories/`, `equipment-assets/`, `equipment-movements/` (`checkout-batch/`, `checkin-batch/`, `extend/`, `form-options/`, `{id}/transfer/`, `slip/`)
- `work-schedule/settings/`, `work-schedule/project-entries/`
- `work-schedule/staff-assignment-stats/` · `…/details/`

### Khách hàng

- `customers/` (CRUD, `?search=&group=<id>|none&status=&kind=`, `page_size` ≤ 1000), `customers/import/` (multipart `file`, `dry_run`), `customers/bulk-group/`, `customers/<id>/merge/`, `customer-groups/` (CRUD, `customer_count`), `customers/<id>/buildings/`, `customers/building-options/`, `customers/links-summary/`, `customers/unlinked/?kind=`, `customers/assign-links/`, `customers/auto-link/`, `customer-options/` (ô chọn trong form phiếu); các phiếu / công trình trả `customer` và nhận `customer_id`

### Sự kiện & Thiệp mời

- `invite-events/` (+ `<id>/preview-link/`, `<id>/add-staff/`, `<id>/send-telegram/`, `<id>/remind/`, `<id>/import-guests/`, `<id>/background/`, `<id>/album/`, `<id>/checkin-code/`, `<id>/save-template/`, `staff-options/`, `notify-options/`), `invite-templates/`, `invite-guests/?event=` (+ `<id>/checkin/`, `<id>/invite-text/`, `<id>/mark-sent/`)
- Công khai (không JWT): `public/invite/<mã>/` (GET), `public/invite/<mã>/rsvp/` (POST), `public/invite/<mã>/background/`, `public/invite/<mã>/album/<id>/`

### Thông báo

- `announcements/?year=` (CRUD; tạo kèm `template_id` / `copy_from`), `announcements/year/?year=` (Lịch năm), `announcements/prefill/?theme=&year=`, `announcements/calendar/?start=&end=&return=`, `announcements/<id>/background/` (POST / DELETE), `…/background-image/`, `…/save-template/`, `announcement-templates/` (list, đổi tên, xóa; `…/<id>/background-image/`), `…/<id>/publish/`, `…/<id>/share/`, `…/<id>/share-text/`, `…/<id>/send-plan/`, `…/<id>/send-telegram/`, `…/<id>/sends/`, `announcements/departments/`
- `announcements-current/` (dải trang Hôm nay, mọi người đăng nhập) + `announcements-current/<id>/poster/`
- Công khai (không JWT): `public/invite/tb/<mã>/` (trang HTML) + `…/poster.jpg` — trên tên miền thiệp là `/tb/<mã>`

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

**Google Drive:** Hệ thống → Backup → khu **Google Drive**. Mỗi bản backup được đẩy lên một thư mục Google Drive, kết nối bằng tài khoản Google (OAuth, thư mục My Drive hoặc Shared Drive) hoặc service account (Shared Drive), giữ 15 bản mặc định, có nút tải bản trên Drive về để khôi phục. Mỗi ngày tác vụ **Kiểm tra bản backup** mở bản mới nhất để chắc chắn khôi phục được. Cài đặt: [docs/HUONG_DAN_BACKUP_GOOGLE_DRIVE.md](./docs/HUONG_DAN_BACKUP_GOOGLE_DRIVE.md).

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
DEFAULT_ADMIN_PASSWORD=             # trống = khởi tạo admin ở trang Đăng nhập
# Trợ lý tra cứu (tùy chọn)
MYSQL_RO_USER=maintenance_ro        # user MySQL chỉ SELECT; trống = user của app + phiên read-only
MYSQL_RO_PASSWORD=...
GEMINI_CHAT_MODEL=                  # ghi đè model trợ lý; trống = theo Hệ thống → Cài đặt
ASSISTANT_THROTTLE_RATE=6/minute
```

**User MySQL chỉ đọc cho Trợ lý tra cứu.** Volume MySQL mới: đặt `MYSQL_RO_USER` / `MYSQL_RO_PASSWORD` trong `.env` trước khi `docker-compose up` (script `docker/mysql/init/02-assistant-readonly-user.sh`). Máy chủ đang chạy: tạo bằng tay rồi thêm hai biến vào `.env` và tạo lại container backend:

```bash
docker exec -it maintenance_ops_mysql mysql -uroot -p
CREATE USER 'maintenance_ro'@'%' IDENTIFIED BY '<mật khẩu mạnh>';
GRANT SELECT, SHOW VIEW ON maintenance_ops.* TO 'maintenance_ro'@'%';
FLUSH PRIVILEGES;
```

Chưa tạo user này trợ lý vẫn chỉ đọc (router + chặn câu lệnh ghi + phiên `transaction_read_only`), user riêng là thêm một lớp ở mức quyền MySQL.

**Frontend:**

```env
VITE_API_URL=http://localhost:8000/api
```

### Tên miền sự kiện (sukien.giabaosecurity.vn)

Làm một lần trên máy chủ:

1. DNS: bản ghi `A` `sukien` → IP VPS (cùng IP với `baotri`).
2. Proxy HTTPS ngoài của VPS (nơi đang cấp chứng chỉ cho `baotri`): thêm tên miền `sukien.giabaosecurity.vn`, chuyển vào cổng `3001` như `baotri`, cấp chứng chỉ (vd. certbot).
3. Nếu `.env` có `ALLOWED_HOSTS` / `CORS_ALLOWED_ORIGINS` / `INVITE_PUBLIC_BASE_URL`: thêm `sukien.giabaosecurity.vn` (và đặt `INVITE_PUBLIC_BASE_URL=https://sukien.giabaosecurity.vn`). Giữ `thiepmoi.giabaosecurity.vn` (DNS + chứng chỉ + proxy) để link / QR đã gửi trước 03/12/2026 vẫn mở được — khối nginx nhận cả hai tên. Đổi tên miền khác: đặt `INVITE_PUBLIC_BASE_URL` (link + QR) và sửa `server_name` khối thiệp trong `nginx/default.conf`.
4. `docker compose build frontend && docker compose up -d frontend nginx` (frontend có thêm bản build `dist-invite`, phục vụ ở cổng nội bộ 8081).
   VPS chạy `scripts/deploy-vps.sh` (build trên host, không build image): `npm run build` đã tạo cả `frontend/dist-invite`; file `docker-compose.vps.yml` trên VPS phải mount thêm cho service `frontend`: `./frontend/dist-invite:/usr/share/nginx/invite:ro` và `./frontend/nginx.conf:/etc/nginx/conf.d/default.conf:ro` (khối cổng 8081 nằm trong file này).

Khối nginx của tên miền thiệp chỉ cho `/api/public/invite/`, logo công ty và trang thiệp; mọi `/api/`, `/admin/`, `/media/`, `/static/` khác trả 404, có giới hạn tần suất theo IP. Dev: `cd frontend && npm run dev:invite` (cổng 5174, mở `http://localhost:5174/<mã>`).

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
| [docs/HUONG_DAN_TRIEN_KHAI_WEB_UI.md](./docs/HUONG_DAN_TRIEN_KHAI_WEB_UI.md) | Triển khai Web UI LAN |
| [docs/HUONG_DAN_EXPORT_SQL_SEED.md](./docs/HUONG_DAN_EXPORT_SQL_SEED.md) | Export/import SQL seed |
| [docs/SETUP_PUBLIC_DOMAINS.md](./docs/SETUP_PUBLIC_DOMAINS.md) | Domain công khai |
| [docs/PRE_DEPLOY_CHECKLIST.md](./docs/PRE_DEPLOY_CHECKLIST.md) | Checklist deploy |
| [docs/BAO_CAO_QUAN_LY_DU_AN.md](./docs/BAO_CAO_QUAN_LY_DU_AN.md) | Module dự án (WBS/Gantt) |
| [docs/PM_IMPLEMENTATION_PLAN.md](./docs/PM_IMPLEMENTATION_PLAN.md) | Kế hoạch PM |
| [docs/PHAN_TICH_GIA_TRI_PHAN_MEM_V1.md](./docs/PHAN_TICH_GIA_TRI_PHAN_MEM_V1.md) | Phân tích giá trị V1 |
| [docs/DE_XUAT_TINH_NANG_V2.md](./docs/DE_XUAT_TINH_NANG_V2.md) | Roadmap V2 |
| [docs/BACKUP_REVIEW.md](./docs/BACKUP_REVIEW.md) | Review backup |
| [frontend/HUONG_DAN_THEM_LOGO.md](./frontend/HUONG_DAN_THEM_LOGO.md) | Logo UI / báo cáo |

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

Thường do timeout nginx hoặc backend chưa healthy: xem `docker-compose logs -f backend`, trạng thái container và trang Hệ thống → Cấu hình máy chủ.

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

### Version 1.9 — Gắn khách hàng vào công trình và việc

- Ô Khách hàng trong form Công trình bảo trì, Sửa chữa, Hạng mục nhỏ, Dự án, Bảo hành; Sự cố / Bảo trì theo công trình; tự gắn theo tên; màn Gắn phiếu cũ; số công trình · việc của từng khách hàng

### Version 1.8 — Khách hàng (GĐ1)

- Trang **Khách hàng** (`/customers`): nhóm khách hàng, người liên hệ, tên khác trên phiếu cũ, nhập Excel (kể cả file nháp lập từ dữ liệu cũ), gộp khách hàng trùng, đổi nhóm hàng loạt, xuất Excel

### Version 1.7 — Thông báo nghỉ lễ & sự kiện

- Trang **Thông báo** (`/announcements`): Lịch năm các ngày lễ theo luật Việt Nam + Team Building + chủ đề tự do, ngày nghỉ tự điền từ mục Ngày lễ / Điều 112, poster 2 bản (nhân viên / khách hàng), 46 mẫu (5 / dịp + Ảnh nền + mẫu chung), ảnh nền riêng, mẫu của công ty, dùng lại năm trước, gửi Telegram cho nhân viên, link công khai cho khách, nhắc HR trước lễ, dải thông báo trang Hôm nay, lời chúc trên trang Đăng nhập, xuất JPG 3 khổ và in A4

### Version 1.6 — Sự kiện & Thiệp mời

- Trang **Sự kiện** (`/events`): tạo sự kiện, 40 mẫu thiệp × bảng màu × hiệu ứng, sửa toàn bộ nội dung, bật / tắt, thời gian hiệu lực, khách mời (nội bộ + khách ngoài) với link + QR riêng, xác nhận tham dự, check-in tay
- 40 mẫu thiệp (4 loại × 10) có ảnh thu nhỏ khi chọn; thiệp công khai ở tên miền riêng, bản build riêng (~56 KB gzip), cách ly với app quản lý

### Version 1.5 — Trợ lý tra cứu

- **Trợ lý tra cứu** (Gemini function calling, nút trên header): hỏi đáp số liệu bằng tiếng Việt về lịch công tác, bảo trì, sự cố, sửa chữa, doanh thu, dự án, hạng mục nhỏ; bảng chi tiết xuất Excel / PDF
- Chỉ đọc nhiều lớp: hàm đọc cố định, kết nối CSDL chỉ đọc + chặn câu lệnh ghi, phân quyền theo ma trận vai trò và phạm vi dữ liệu
- Model theo việc thêm **Trợ lý tra cứu** (Tự động = Flash-Lite, Flash dự phòng); giới hạn câu / người / ngày và lượt Gemini / ngày; nhật ký câu hỏi ở trang Log

### Version 1.4 — backup ngoài máy chủ

- **Backup lên Google Drive** (tài khoản Google qua OAuth hoặc service account + Shared Drive): tự đẩy bản mới, giữ N bản, thử lại khi lỗi, tải bản trên Drive về để khôi phục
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
- Khung app: chuông, Trợ lý tra cứu, menu mobile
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
- Sửa lỗi ops (502/404, media, routing)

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
