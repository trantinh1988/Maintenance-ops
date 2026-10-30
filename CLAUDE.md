# CLAUDE.md

Hướng dẫn cho Claude Code khi làm việc trong repo **Maintenance Ops Platform** (Gia Bảo — GBC).
Tài liệu người dùng đầy đủ ở [README.md](./README.md). File này tóm tắt theo **module** để biết sửa ở đâu.

---

## 1. Tổng quan nhanh

| Tầng | Công nghệ | Thư mục |
|------|-----------|---------|
| Backend | Django 4.2 + DRF, JWT (simplejwt), Gunicorn | `backend/app/`, `backend/maintenance_ops/` |
| DB | MySQL 8 (Docker) · SQLite khi `USE_SQLITE=true` | |
| Cache | Redis 7 (`REDIS_URL`) — cache kế hoạch bảo trì | |
| Frontend | React 18 + Vite 5 + Ant Design 5 + Zustand + React Router 6 | `frontend/src/` |
| Hạ tầng | Docker Compose: mysql, redis, backend, frontend/nginx, `backup-cron`, `plan-cache-warmer`, proxy | `docker-compose.yml`, `nginx/` |

- Ngôn ngữ UI, comment, message lỗi: **tiếng Việt**. Giữ nguyên phong cách đó.
- Trợ lý AI / Ollama đã gỡ (`backend/app/ai_assistant/`, `docs/AI_*` chỉ còn lịch sử). Không phát triển thêm.
- Các file `*.md` ở gốc ngoài README (`README_FIXES.md`, `DEPLOY_NOW.md`, `GIAI_DOAN_*`…) là ghi chú lịch sử.
- Script sửa lỗi một lần và script Ollama cũ nằm ở `scripts/legacy/`, không dùng trong vận hành.
- CI: `.github/workflows/ci.yml` chạy trên push/PR vào `main`: test backend với MySQL 8, `makemigrations --check`, build frontend. Sửa model thì phải kèm migration, nếu không CI đỏ.

### Lệnh thường dùng

```bash
# Docker
docker-compose up -d --build
docker-compose logs -f backend
docker exec -it maintenance_ops_backend python manage.py migrate

# Backend dev (MySQL Docker ở localhost:3307, cấu hình trong backend/.env)
cd backend && python manage.py runserver
# Test backend: chạy trên MySQL (Django tự tạo DB test_maintenance_ops).
# Không dùng SQLite: chuỗi migration hiện không chạy được trên SQLite.
cd backend && python manage.py test app.tests.test_telegram_dispatch
cd backend && python manage.py test app.tests          # toàn bộ, ~8 phút
cd backend && python manage.py test app.tests --keepdb # giữ DB test giữa các lần chạy, nhanh hơn nhiều
# Rollup dự án chạy qua transaction.on_commit: test gọi API tạo/sửa/xóa công việc phải dùng
# TransactionTestCase (commit thật), TestCase không bao giờ chạy callback on_commit.

# Frontend
cd frontend && npm run dev      # http://localhost:5173, VITE_API_URL=http://localhost:8000/api
cd frontend && npm run build    # không có script test/lint cho frontend
```

---

## 2. Quy ước xuyên suốt (đọc trước khi sửa bất kỳ module nào)

### Menu + phân quyền = một nguồn sự thật

Thêm / đổi một trang menu phải sửa **đồng bộ 4 chỗ**:

1. `frontend/src/utils/navigationConfig.js` — node trong `NAVIGATION_TREE` (`key`, `path`, `module`, `actions`, `routes`, `adminOnly`, `iconName`).
2. `frontend/src/App.jsx` — `<Route>` bọc `PermissionRoute` hoặc `AdminRoute`.
3. `backend/app/services/role_permissions.py` — thêm `module` vào `MODULE_ACTIONS` (và `RESTRICTED_ADMIN_MODULES` nếu là trang Hệ thống).
4. `frontend/src/utils/pageTitle.js` — `ROUTE_ENTRIES` cho tiêu đề trang.

Nếu dùng icon mới: thêm vào `MENU_ICON_MAP` trong `components/Layout/AppLayout.jsx`. Trang thuộc nhóm Hệ thống còn phải thêm `pathname.startsWith(...)` trong `getOpenMenuGroups` / `getSelectedMenuKeys` của AppLayout.

- Quyền: ma trận `view | create | edit | delete` theo module. FE: `utils/permissions.js`, `utils/rolePermissions.js`, `hooks/useModulePermission.js`. BE: `app/permissions.py`, `module_action_map` trên ViewSet.
- Vai trò: `admin`, `manager`, `hr`, `project_manager`, `sale`, `office`, `warehouse_keeper`, `technician` (`technician` không vào Web UI — `NO_UI_ROLES`).
- `Role.permissions` còn key đời cũ (`LEGACY_MODULE_KEYS`: maintenance, assignments, reports, users_employee) = vai trò chưa từng lưu từ trang Vai trò → `get_role_permissions_by_code` dùng mẫu `ROLE_DEFAULT_PERMISSIONS`. DB tạo mới (CI, máy chủ mới) đều ở trạng thái này.
- Phạm vi việc của kỹ thuật viên: `services/technician_work_access.py`.

### Tài khoản đăng nhập ↔ hồ sơ nhân viên

- Hai loại bản ghi `User`: **hồ sơ nhân viên** (role `technician` + `employee_code`, trang Nhân sự, không đăng nhập được) và **tài khoản đăng nhập** (tab Tài khoản ở `/users`). Một người có cả hai thì tài khoản trỏ tới hồ sơ qua `User.staff_profile` (OneToOne, migration `0175`).
- **Người phụ trách** (Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ, Bảo hành) luôn là hồ sơ nhân viên: FE lọc bằng `filterLeaderUsers`; BE có `pre_save` cuối `signals.py` quy tài khoản về hồ sơ đã liên kết. `Project.project_manager` vẫn là tài khoản (phạm vi QL dự án).
- "Cùng một người" chỉ theo liên kết tường minh: `staff_task_service.task_subject_ids` / `linked_staff_user_id`, `telegram_service._resolve_lead_recipient`, `HROverviewService._login_aliases_for_roster`. Không khớp theo họ tên hay đuôi `.pm` nữa.
- Bảo mật (`UserSerializer.validate`, `UserViewSet`, `auth_views.py`): `User.is_active` = `status == 'active'` và chưa nghỉ việc, nên tài khoản ngừng/nghỉ việc bị chặn cả đăng nhập lẫn JWT đang dùng. Chỉ admin được đặt mật khẩu, gán vai trò khác `technician`, liên kết hồ sơ, sửa/xóa/cho nghỉ tài khoản đăng nhập. Không tự đổi vai trò / ngừng chính mình; luôn còn ≥ 1 admin hoạt động. Không có mật khẩu mặc định (tạo không mật khẩu = không đăng nhập được). Sai mật khẩu 5 lần → khóa tên đăng nhập 15 phút (cache). Test: `app/tests/test_account_security.py`.

### Frontend

- API client: `utils/api.js` (axios + JWT, `getResponseObject`), cache `utils/apiCache.js`.
- Auth: `store/authStore.js` (Zustand, sessionStorage). `ProtectedRoute` / `AdminRoute` chuyển về `/login` kèm `state.from`; sau đăng nhập quay lại qua `utils/returnPath.js#safeReturnPath`.
- Mobile: `hooks/useIsMobile.js` (< 768px). Hầu hết trang có `components/mobile/*MobileList.jsx` riêng — sửa cột bảng desktop thì kiểm tra cả bản mobile.
- Xuất báo cáo: mẫu chung `*ReportData.js` → `*ReportExcel.js` / `*ReportHtml.js` (PDF qua in HTML). Tiện ích: `utils/listReportKit.js`, `utils/xlsxDownload.js`, `utils/reportLogo.js`.
- Mở form tạo qua query `?create=1`; mở đúng bản ghi qua `?id=<id>`.
- Trang mới thêm vào `App.jsx` bằng `lazy(() => import(...))`; `<Suspense>` đã đặt sẵn quanh `<Outlet>` trong AppLayout.

### Giao diện (màu, bố cục, nút)

- Màu và theme ở **một chỗ**: `src/theme/index.js` (`BRAND`, `TONE`, `appTheme` cho `ConfigProvider`) và biến `--app-*` đầu `index.css`. Không viết mã màu mới trong trang; không dùng gradient, `backdrop-filter`, hiệu ứng nhấc/phóng to khi hover.
- Màu trạng thái theo ý nghĩa: `constants/statusTones.js` (đỏ = cần xử lý ngay/quá hạn, cam = chờ/tới hạn, xanh = đang làm, xanh lá = xong, xám = đóng/hủy).
- Màu phân loại cây công trình (Danh mục / Khu vực / Công trình): `NODE_TYPE_COLOR` trong theme — dùng cho icon cây, chip thống kê, thẻ tổng quan; không dùng làm màu trạng thái.
- Component chuẩn `components/ui/`: `StatusTag`, `StatCards` (thẻ KPI, bấm để lọc), `PageToolbar` (trái: nút chính "Thêm…" + thao tác theo ngữ cảnh · phải: Năm, Bộ lọc, Làm mới, Xuất), `FilterButton` (luôn hiện số điều kiện đang lọc), `ReloadButton`, `RowActions` (cột thao tác luôn hiện, xóa luôn hỏi xác nhận, ≥4 thao tác gom vào "⋯"), `ExportMenu` (gom Excel/PDF/In vào một nút "Xuất"; `Maintenance/components/ExportMenuButton` là wrapper cũ), `BulkBar` (chỉ hiện khi có dòng được chọn — không đặt "Xóa đã chọn" trên thanh công cụ), `TabLabel` (tab có số đếm), `FormSection` (khối có tiêu đề trong Drawer form), `FormDrawerFooter` (footer Drawer: tóm tắt trái, nút phải), `DateTimeField` (thay DatePicker trong form: máy tính = DatePicker, mobile = ô Ngày + ô Giờ gốc của điện thoại; giá trị vẫn là dayjs).
- Lưới phân công theo ngày: `AssignmentDailyStaffingGrid` (Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ) và `projects/staffing/StaffingTaskGrid` dùng chung phần hiển thị ở `assignments/components/staffingGridParts.jsx` (tiêu đề thứ + ngày, cột hôm nay / Chủ nhật / ngày đã qua, chú thích ca, cuộn tới hôm nay, `formDrawerWidth`, `StaffingFooterSummary`). Drawer có lưới đặt lưới trong khối "Thời gian & phân công" ngay dưới ô ngày.
- Tiêu đề trang đã hiện ở header (`pageTitle.js`) — không lặp lại tiêu đề trong trang.
- Không dùng tab làm nút (vd. tab "Thêm…", tab "Bộ lọc"). Class cũ `equipment-tab-btn` / `page-pill-btn` được chuẩn hóa ở khối "CHUẨN HÓA TAB & NÚT" cuối `index.css`; trang mới không cần dùng.
- antd và dayjs đã đặt tiếng Việt toàn cục (`main.jsx`) — không cần khai báo `locale` riêng cho Pagination/DatePicker.

### Backend

- Một app Django duy nhất `backend/app/`: `models.py`, `serializers.py`, `views.py` (đa số ViewSet), `urls.py` (router + path riêng), các `*_views.py` theo tính năng, logic nghiệp vụ trong `services/`.
- Migration: `backend/app/migrations/` (đã > 170 file). Tạo bằng `makemigrations`, không sửa migration cũ.
- Signals: `signals.py`, `signals_bell.py` (chuông), `signals_activity_log.py`, `signals_admin_activity.py`, `signals_hr.py`.
- **Lưới phân công theo ngày** (daily staffing) là trung tâm dữ liệu nhân sự-công việc, dùng chung cho Lịch công tác, Bảng công việc, OT, Chấm công, Telegram:
  `services/personnel_task_daily_staffing.py` (bảo trì + sự cố), `repair_daily_staffing.py`, `construction_work_daily_staffing.py`, `project_task_daily_staffing.py`.
  Mỗi hàm `bulk_set_*_daily_staffing` gọi `snapshot_staffing` trước và `queue_staffing_delta` sau khi lưu (hook Telegram) — giữ nguyên khi refactor.
  **Ca phải nằm trong khung giờ của việc** (chốt 2026-10-30, `services/shift_day_weight.py` `allowed_shifts_for_work_date`, FE mirror `staffingUtils.allowedShiftsForWorkDate`): chỉ ràng buộc ngày đầu / cuối — S = việc bắt đầu trước 12:00, C = kết thúc sau 13:00, chạm cả hai = N, nằm gọn giờ trưa = S hoặc C; giờ 00:00 hoặc kết thúc không sau bắt đầu = không ràng buộc; Dự án chỉ có ngày nên không áp. Giao diện chặn (ô chỉ xoay qua ca hợp lệ, tự chỉnh khi đổi giờ); backend `fit_shift` khi lưu lưới và `fit_rows_to_window` khi giờ phiếu đổi (signal prune Bảo trì / Sự cố / Hạng mục nhỏ, `repair_fit_daily_staffing` cho Sửa chữa — kể cả ngày trả server tự đặt khi hoàn thành). Test: `test_shift_window.py`.
- Management commands: `backend/app/management/commands/` (`ensure_default_admin`, `run_scheduled_backups`, `telegram_tick`, `system_watch`, `warm_from_schedules`, `recalculate_all_projects`, …).
- Command chạy định kỳ trong worker phải bọc bằng `record_job('<job>')` (`services/job_runs.py`) và khai báo trong `JOBS`, để hiện trên trang Cấu hình máy chủ và được `system_watch` canh. Xem 3.13.
- `middleware/db_connection.py` bỏ qua `close_old_connections()` khi đang trong atomic block. Đừng gỡ điều kiện này, vì nó làm hỏng transaction của mọi test API.

---

## 3. Module

Mỗi module: **route** · **module quyền** · **frontend** · **backend / API** · **lưu ý**.

### 3.1 Khung ứng dụng (Layout, chuông, Bot Search, FAB)

- FE: `components/Layout/AppLayout.jsx` (sidebar, drawer mobile, chip lối tắt, header), `appLayoutMobile.css`
- Chuông: `components/Layout/BellNotifications.jsx`, `hooks/useBellNotifications.js`, `utils/bellMessages.js` ↔ BE `bell_views.py`, `services/bell_events.py`, `signals_bell.py` — `GET /api/bell-feed/`
- Bot Search: `features/botSearch/` (Fuse.js + IndexedDB `lib/idbStore.js`) ↔ BE `search_index_views.py`, `services/search_index_service.py`, `services/search_live_service.py` — `GET /api/search-index/`, `/api/search/`
- FAB tạo nhanh: `features/quickActionFab/` (Sự cố / Sửa chữa / Bảo trì, theo quyền `create`)
- Phiên: `hooks/useAutoLogout.js`, cờ F5 vs đóng tab trong `App.jsx`; JWT hết hạn 8 giờ.
- Hồ sơ cá nhân: `components/ProfileModal.jsx`.

### 3.2 Dashboard — `/` · `dashboard`

- FE: `pages/dashboard/` (`index.jsx`, `hooks/useDashboardData.js`, `components/ModuleKpiSection.jsx`, các `*ListCard`, `*DetailModal`)
- BE: `services/dashboard_schedule_today.py`, `dashboard_schedule_cache.py` — `GET /api/dashboard/`, `/dashboard/home/`, `/dashboard/schedule-today/`

### 3.3 Bảng công việc — `/tasks` · `tasks` (view, edit)

- FE: `pages/tasks/` (`TasksPage.jsx`, `TaskDetailDrawer.jsx`, `SourceTaskStrip.jsx`, `api.js`, `constants.js`)
- BE: `staff_task_views.py`, `services/staff_task_service.py`, `services/staff_task_notify.py`, `services/staff_presence_service.py` — `staff-tasks/`, `…/assignees|status|handover|photos/`
- Gom 5 nguồn: sự cố, sửa chữa, bảo trì, hạng mục nhỏ, dự án. Không tạo/xóa ở đây; phiếu gốc nằm ở module nguồn.
- Deep link: `/tasks?source_type=<kind>&source_id=<id>&day=YYYY-MM-DD` (Telegram dùng cho người thực hiện).

### 3.4 Quản lý công trình

| Trang | Route · module | FE | BE |
|-------|----------------|----|----|
| Tổng quan | `/construction-mgmt/overview` · `construction_overview` | `pages/constructionOverview/` | `services/construction_overview_kpi.py` |
| Dự án | `/projects` · `projects` | `pages/Projects.jsx`, `pages/projects/` | `projects/`, `project-phases|items|tasks|…/` |
| Workspace | `/projects/:id` | `pages/ProjectDetail.jsx`, `pages/projects/workspace/` (WBS + Gantt), `staffing/`, `report/` | `services/project_*`, `services/schedule/`, `services/engines/`, `services/progress/`, `mixins/project_access.py` |
| Hạng mục nhỏ | `/assignments/construction` · `assignments_construction` | `pages/constructionWork/` | `construction-works/`, `services/construction_work_access.py`, `construction_work_daily_staffing.py`, `warranty_from_construction.py` |

- Lịch dự án: forward scheduler + phụ thuộc FS (`services/schedule/`), baseline, đường găng, EV — có test riêng (`test_project_*`). Chạy test khi đụng vào.
- `project_orchestrator.py` / `project_recalc_executor.py` điều phối tính lại tiến độ; `recalculate_all_projects` để chạy lại toàn bộ.
- Tài liệu: [docs/BAO_CAO_QUAN_LY_DU_AN.md](./docs/BAO_CAO_QUAN_LY_DU_AN.md).

### 3.5 Quản lý bảo trì

| Trang | Route · module | FE | BE |
|-------|----------------|----|----|
| Tổng quan | `/maintenance/overview` · `maintenance_overview` | `pages/maintenanceOverview/` | |
| Công trình bảo trì | `/buildings/list` · `buildings` | `pages/buildings/` (split pane, cây danh mục → khu vực → công trình), `pages/BuildingDashboard.jsx`, `pages/SystemDetails.jsx` | `buildings/`, `system-types/`, `organizations/`, `services/building_catalog.py` |
| Thiết bị | `/equipment` · `equipment` | `pages/Equipment.jsx`, `pages/equipment/` | `equipment/` |
| Kế hoạch | `/maintenance/projects` (cũng `/maintenance`) · `maintenance_plans` | `pages/Maintenance/` (Context + 5 tab: hợp đồng, đợt, tới hạn, quá hạn, chu kỳ) | `maintenance/schedules|cycles|plans|plan-items/`, `maintenance_sync.py` |
| Biên bản | `/maintenance/reports` · `maintenance_reports` | `pages/MaintenanceReports.jsx` | `maintenance/reports/` |
| Lịch sử | `/maintenance/history[/:id]` · `maintenance_history` | `pages/MaintenanceHistory*` | `maintenance/history|logs/` |

- Cache Redis kế hoạch + service `plan-cache-warmer` (`warm_from_schedules`). Đổi logic kế hoạch thì nhớ cache.

### 3.6 Công trình bảo hành — `/maintenance/warranty-projects` · `maintenance_warranty`

- FE: `pages/WarrantyProjects.jsx`, `pages/warranty/`
- BE: `warranty-projects/`, `services/warranty_from_construction.py` (nguồn từ dự án / hạng mục nhỏ)

### 3.7 Bảo trì & Sửa chữa

| Trang | Route · module | FE | BE |
|-------|----------------|----|----|
| Tổng quan | `/incidents-repairs/overview` · `incidents_repairs_overview` | `pages/incidentsRepairsOverview/` | |
| Bảo trì (điều phối) | `/assignments/add` · `assignments_maintenance` | `pages/Assignments.jsx`, `pages/assignments/` (`MaintenanceWorkBoard`, `AssignmentDailyStaffingGrid`) | `personnel/assignments|tasks|work-logs/`, `personnel_task_daily_staffing.py` |
| Sự cố | `/incidents` · `incidents` (+ `assignments_incidents`) | `pages/incidents/` (Work board theo công trình + danh sách, chuyển giao, PDF xác nhận) | `incidents/`, `services/incident_workflow.py`, `incident_code.py`, `incident_site_resolve.py` |
| Sửa chữa | `/repairs` · `repairs` | `pages/repairs/` (`RepairsHub.jsx` chứa 2 tab) | `repairs/`, `repair_daily_staffing.py` |
| Doanh thu | `/repairs?tab=revenue` · `repairs_revenue` (ẩn menu) | `pages/repairRevenue/` | |

- Bộ lọc dùng chung: `components/incidentsRepairs/`, `utils/incidentRepairQuery.js`, `constants/incidentRepairLabels.js`.
- Điều phối dùng `components/workDispatch/`.

### 3.8 Quản lý nhân sự (admin / manager / hr)

| Trang | Route · module | FE | BE |
|-------|----------------|----|----|
| Tổng quan | `/hr/overview` · `hr_overview` | `pages/hrOverview/` | `services/hr_overview_service.py` — `hr/overview/` |
| Nhân viên | `/hr?tab=employees` · `hr_employees` | `pages/hr/HRManagement.jsx`, `tabs/HREmployeeTab.jsx` (có cột **Telegram**) | `hr_views.py`, `services/hr_services.py`, `departments/`, `users/` |
| Chấm công | `/hr/attendance` · `hr_attendance` | `pages/hr/AttendancePage.jsx`, `tabs/attendance/` (bảng V/S/C/X, lễ, phép, nghỉ việc, OT) | `hr/timesheets|leave-requests|overtime|holidays|leave-balances/`, `overtime_utils.py`, `services/leave_utils.py`, `signals_hr.py` |
| Lịch công tác | `/reports/employee` · `hr_schedule` | `pages/Reports.jsx`, `pages/workSchedule/` (+ `staffAssignmentStats/`) | `work_schedule_*_views.py`, `services/staff_assignment_stats_service.py`, `work_schedule_project.py` |
| KPI | `/hr/kpi` · `hr_kpi` (ẩn) | `pages/hr/KPIPage.jsx` | `hr/kpis/` |

- OT tự đồng bộ từ lưới phân công (test `test_ot_*`). Nghỉ việc cắt phân công: `services/terminate_assignment_cutover.py`.

### 3.9 Quản lý vật tư — `/materials` · `materials`

- FE: `pages/hr/materials/` (tab tồn kho, lịch sử mượn/trả, quá hạn; modal checkout/checkin/transfer)
- BE: `warehouse_views.py`, `services/warehouse_service.py` — `equipment-asset-categories|equipment-assets|equipment-movements/`
- `warehouse_keeper` vào thẳng trang này sau đăng nhập.

### 3.10 Tài nguyên

| Trang | Route · module | FE | BE |
|-------|----------------|----|----|
| Hướng dẫn vận hành | `/resources/operation` · `resources_operation` | `pages/resources/ResourcesPage.jsx` (dùng chung 3 trang) | `resource_views.py` — `resource-files/`, `resource-brands/`, `resource_brand_catalog.py` |
| Tài liệu hệ thống | `/resources/system-info` · `resources_system` | như trên | như trên |
| Tài liệu theo công trình | `/resources/technical` · `resources_technical` | như trên | như trên |
| Cấu hình hệ thống | `/resources/system-config` · `resources_system_config` | `pages/resources/SystemConfigPage.jsx`, `ConfigSecret.jsx` | `system_config_views.py`, `system_config_service.py`, `secret_box.py` (mã hóa mật khẩu) |
| Công cụ | `/resources/tools` · (không có module) | `pages/tools/` (logic tính trong `*Math.js`, không gọi API) | — |

### 3.11 Hệ thống (admin — `adminOnly`)

| Trang | Route · module | FE | BE |
|-------|----------------|----|----|
| Quản trị viên | `/users` · `users_admin` | `pages/Users.jsx`, `pages/users/` (tab Tài khoản, Vai trò; `RoleFormModal` = ma trận quyền) | `users/`, `roles/`, `services/user_service.py`, `services/role_permissions.py`, `auth_views.py` (đăng nhập, khóa tạm) |
| Backup | `/backup` · `system_backup` | `pages/Backup.jsx` | `backup_views.py`, `backup_schedule_*`, command `run_scheduled_backups` (container `backup-cron`). `should_run_schedule` bù khung giờ bị lỡ (`next_run` đã qua mà chưa có bản thành công), giãn thử lại 30 phút; `mark_interrupted_backups` đánh dấu bản kẹt "đang xử lý" |
| Log | `/log` · `system_log` | `pages/Log.jsx` | `system-logs/`, `activity-logs/`, `login-history/`, `admin_activity_views.py` |
| Cấu hình máy chủ | `/system/host` · `system_host` | `pages/SystemHost.jsx`, `pages/systemHost/JobsPanel.jsx` (tác vụ nền) | `host_status_views.py`, `services/host_status.py` — `GET /api/system/host/?refresh=1`; tác vụ nền xem 3.13 |
| **Telegram** | `/system/telegram` · `system_telegram` (view, edit) | `pages/TelegramSettingsPage.jsx` | xem 3.12 |

### 3.12 Bot Telegram (mới — chưa có trong README)

Gửi việc trong ngày cho nhân viên qua Telegram, lấy dữ liệu từ **lưới phân công theo ngày** của 5 nguồn.

**Giao diện**

- `Hệ thống → Telegram` (`/system/telegram`, `TelegramSettingsPage.jsx`):
  - Bật/tắt gửi, **Giờ gửi** (mặc định 06:30), **Gửi việc của** hôm nay / ngày mai.
  - Token bot (từ BotFather, lưu che `bot_token_masked`, để trống = không đổi), **Địa chỉ ứng dụng trong tin** (`app_base_url`, fallback `FRONTEND_URL`).
  - Bật theo loại việc: Bảo trì, Sửa chữa, Sự cố, Hạng mục nhỏ, Dự án.
  - Người nhận: Người phụ trách / Người thực hiện. Tùy chọn: **Sự cố gửi ngay khi lưu**, **Đổi ca hoặc rút khỏi lưới**.
  - Nút **Kiểm tra bot** (`getMe`, lưu `bot_username`), **Gửi ngay** (force), **Lưu cấu hình**; bảng **Nhật ký gửi** (50 dòng gần nhất).
- Liên kết nhân viên: `pages/users/modals/UserFormModal.jsx` (mode `employee`, khi sửa) — nút **Liên kết Telegram** mở `https://t.me/<bot>?start=<code>`, nút **Gửi thử**.
- Trạng thái liên kết: cột **Telegram** trong `pages/hr/tabs/HREmployeeTab.jsx` (+ `EmployeesMobileList.jsx`) từ `telegram_linked` / `telegram_username` của `UserSerializer`.

**Backend**

| Thành phần | File |
|-----------|------|
| Model | `models.py`: `TelegramSettings` (singleton pk=1; `bot_token` lưu **mã hóa** bằng `secret_box`, luôn đọc qua `bot_token(row)`; trường `alert_*` cho cảnh báo hệ thống), `TelegramDigestStamp` (user + ngày + fingerprint, chống gửi trùng), `TelegramMessageLog` (kind: scheduled/immediate/change/removal/test; status: sent/skipped/failed; giữ tối đa `LOG_KEEP=2000`). `User` thêm `telegram_chat_id`, `telegram_username`, `telegram_link_code`. Migration `0171_telegram_settings.py` |
| Service | `services/telegram_service.py` — toàn bộ logic (gọi Bot API bằng `urllib`, không dùng thư viện ngoài) |
| View | `telegram_views.py` (quyền `IsAdminOrManager`); action `telegram` trên `UserViewSet` trong `views.py` |
| Command | `management/commands/telegram_tick.py` → `tick()` |
| Lịch chạy | container `backup-cron` trong `docker-compose.yml`: mỗi **60 giây** chạy `run_scheduled_backups` rồi `telegram_tick` |
| Test | `app/tests/test_telegram_dispatch.py` |

**API**

| Method | Path | Việc |
|--------|------|------|
| GET / PUT | `/api/system/telegram/` | Đọc / lưu cài đặt (`send_time` dạng `HH:mm`) |
| POST | `/api/system/telegram/check/` | Kiểm tra token, cập nhật `bot_ok`, `bot_username` |
| POST | `/api/system/telegram/send-now/` | `run_due_digest(force=True)` |
| GET | `/api/system/telegram/logs/?limit=&offset=&kind=` | Nhật ký gửi |
| GET / POST | `/api/users/:id/telegram/` | Trạng thái liên kết; POST `{action: "link" \| "test"}` |
| POST | `/api/system/telegram/alert-test/` | Gửi tin thử cho người nhận cảnh báo hệ thống |

**Luồng hoạt động**

1. **Liên kết**: `prepare_link` tạo `telegram_link_code` → nhân viên mở link, bấm Start → `poll_once()` (long-poll `getUpdates`, lưu `update_offset`) bắt `/start <code>` và gán `telegram_chat_id`. Một chat chỉ gắn một user.
2. **Tin theo giờ**: `tick()` → `run_due_digest()` khi `next_run <= now` → `send_digest_for_date()` gom việc theo người (`collect_slots` → `items_for_user`), so `fingerprint` với `TelegramDigestStamp` để bỏ qua nếu lịch không đổi.
3. **Tin tức thì**: các `bulk_set_*_daily_staffing` gọi `queue_staffing_delta(kind, id, before, actor)` → `transaction.on_commit` → `notify_staffing_delta()` so snapshot trước/sau, gửi cho người được thêm, đổi ca hoặc bị rút (tùy `incident_immediate`, `notify_on_change`).
4. **Link trong tin**: người thực hiện → `/tasks?source_type=…&source_id=…&day=…`; người phụ trách → trang nguồn (`/assignments?id=`, `/incidents?id=`, `/repairs?id=`, `/assignments/construction?id=`, `/projects/:pid?tab=staffing&task=`). Mở link khi chưa đăng nhập sẽ quay lại đúng trang sau login (`safeReturnPath`).

**Lưu ý khi sửa**

- `kind` dùng thống nhất: `maintenance`, `incident`, `repair`, `construction`, `project`. Trạng thái đóng (không gửi) khai báo ở `CLOSED_*` đầu file service.
- Mọi lỗi gửi được ghi vào `TelegramMessageLog`, không raise ra luồng lưu lưới — giữ nguyên nguyên tắc này để lưu phân công không bao giờ hỏng vì Telegram.
- Test dùng `unittest.mock.patch` cho `telegram_api` / `send_text`; không gọi Telegram thật trong test.

### 3.13 Tác vụ nền và cảnh báo hệ thống

Theo dõi các job chạy định kỳ và báo sự cố qua bot Telegram cho người được chọn.

| Thành phần | File |
|-----------|------|
| Model | `JobRun` (mỗi lần chạy: job, status ok/failed/running, trigger schedule/manual, thời lượng, detail; giữ 500 lần gần nhất mỗi job), `SystemAlertState` (một dòng mỗi loại sự cố: active, lần báo cuối). Migration `0172_job_runs_system_alerts.py` |
| Ghi nhật ký | `services/job_runs.py`: `JOBS` (backup, telegram_tick, system_watch, drive_sync, restore_check, plan_warm), `record_job()`, `job_summaries()`, `start_manual_run()` (thread nền, gọi command với `--trigger manual`) |
| Cảnh báo | `services/system_alerts.py`: `evaluate()` (các quy tắc) → `run_watch()` (so với `SystemAlertState`, gửi mới, nhắc lại sau 6 giờ, báo "Đã ổn"; khóa `select_for_update` dòng TelegramSettings để hai worker không gửi trùng) |
| Command | `system_watch` chạy mỗi vòng ở **cả** `backup-cron` và `plan-cache-warmer`, để hai worker canh nhau |
| API | `GET /api/system/jobs/` (tóm tắt + cảnh báo đang mở), `GET /api/system/jobs/<job>/runs/`, `POST /api/system/jobs/<job>/run/` (409 nếu đang chạy, 400 với `backup`) — quyền `IsAdminOrManager` |
| UI | Khu **Tác vụ nền** ở trang Cấu hình máy chủ; khu **Cảnh báo hệ thống** ở trang Telegram (bật/tắt, người nhận là nhân viên đã liên kết Telegram, ngưỡng ổ đĩa, gửi thử) |
| Test | `app/tests/test_system_alerts.py` |

Các quy tắc cảnh báo hiện có:
- lịch backup trễ quá 2 giờ (`BackupSchedule.next_run`);
- bản backup mới nhất lỗi, hoặc treo quá 3 giờ;
- bản ghi backup "hoàn thành" nhưng file không còn trên đĩa (5 bản gần nhất);
- job không chạy quá `max(30 phút, 5 × interval)`;
- job lỗi 3 lần liên tiếp;
- ổ chứa `MEDIA_ROOT` vượt ngưỡng `alert_disk_percent`;
- Redis không đọc/ghi được;
- Google Drive: lỗi kết nối, bản backup đẩy lỗi đủ 3 lần, bản mới nhất quá 2 giờ chưa lên Drive;
- kiểm tra khôi phục hằng ngày (`restore_check`) thất bại.

Thêm một quy tắc: viết hàm trả về `_problem(key, title, message)` rồi gọi nó trong `evaluate()`. `key` phải ổn định để chống gửi lặp.

### 3.14 Backup lên Google Drive

Đẩy mỗi bản backup lên một thư mục trong **Shared Drive** (Google Workspace) bằng **service account**, và kiểm tra hằng ngày rằng bản mới nhất khôi phục được. Hướng dẫn cài đặt cho người dùng: [docs/HUONG_DAN_BACKUP_GOOGLE_DRIVE.md](./docs/HUONG_DAN_BACKUP_GOOGLE_DRIVE.md).

| Thành phần | File |
|-----------|------|
| Model | `BackupDriveSettings` (singleton pk=1; `credentials` = khóa JSON service account **mã hóa** bằng `secret_box`, không bao giờ trả ra API), `Backup.drive_*` (status ''/pending/uploaded/failed/removed, file id, số lần thử, lỗi). Migration `0174_backup_google_drive.py` |
| Service | `services/gdrive_backup.py`: ký JWT RS256 bằng `cryptography`, gọi Drive REST v3 qua `urllib` (không dùng thư viện Google); upload resumable 8 MB/khúc; `sync()` đẩy bản chưa lên, thử lại tối đa 3 lần cách 30 phút; `prune()` giữ `keep_count` bản do app tạo (đánh dấu `appProperties`), phần thừa vào thùng rác; `download_to_server()` tải về `media/backups` (chỉ nhận tên `backup_*.zip` trong đúng thư mục) |
| Kiểm tra khôi phục | `services/backup_verify.py`: mở zip + `testzip()`, `database.sql` qua `_validate_sql_dump`, đủ bảng cốt lõi (`users`, `buildings`, `incidents`, `projects`), còn bản sao trên Drive |
| Command | `sync_backups_to_drive` (mỗi phút), `backup_restore_check` (gọi mỗi phút, tự chạy 20 giờ/lần) — cả hai trong vòng `backup-cron` |
| API (chỉ admin, `IsAdminUser`) | `GET/PUT /api/backup-drive/` · `POST …/check/` · `POST …/sync/` · `POST …/upload/<backup_id>/` · `GET …/files/` · `POST …/files/<file_id>/download/` |
| UI | Trang Backup: `pages/backup/components/DriveBackupCard.jsx` (cấu hình, kiểm tra, đồng bộ), `DriveFilesDrawer.jsx` (bản trên Drive, tải về máy chủ), cột **Google Drive** + thao tác **Đẩy lên Drive** trong bảng và danh sách mobile |
| Test | `app/tests/test_gdrive_backup.py` (mock `_call`/`access_token`, không gọi Google thật) |

Lưu ý:
- Service account không có dung lượng My Drive → thư mục **bắt buộc** nằm trong Shared Drive; `check_connection` chặn My Drive.
- Đổi `SECRET_KEY` thì khóa service account (và token Telegram) không giải mã được nữa → phải nạp lại file khóa.
- Bản backup chỉ chứa database, **không** chứa `media/` (ảnh, PDF).

---

## 4. Tài liệu cần cập nhật

- Khi thêm module mới: cập nhật cả README (giao diện + API) và file này (mục 3).
