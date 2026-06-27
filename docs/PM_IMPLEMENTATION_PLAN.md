# Design Document — Module Quản lý Dự án (PM)

**Phiên bản:** 2.2  
**Ngày cập nhật:** 27/06/2026  
**Trạng thái:** Sprint 8 ✅ (Nhân sự + PDF thưởng) — PM module mở rộng post v2  
**Cơ sở:** Design Review v1 + Sprint 1 hoàn thành + Điều chỉnh kiến trúc từ Product Owner

---

## 0. Nguyên tắc thiết kế (bắt buộc)

| # | Nguyên tắc |
|---|------------|
| 1 | **Không bắt chước Microsoft Project** — mọi thay đổi phải mang giá trị thực tế cho PM / Kỹ thuật / Chỉ huy / Ban GĐ |
| 2 | **Logic > UI** — Progress và Schedule phải đúng nghiệp vụ trước khi làm đẹp |
| 3 | **Không thêm tính năng ít dùng** — ưu tiên đơn giản, dễ đào tạo |
| 4 | **Hiệu năng** — Workspace mượt với ~5.000 task, timeline ~365 ngày; không render/gọi API/tính toán dư |
| 5 | **Mở rộng được** — kiến trúc plugin/strategy; không sửa lớn khi thêm Baseline, CPM, EV |

---

## 1. Tóm tắt Sprint 1 (đã triển khai)

### 1.1. Đã hoàn thành

| Hạng mục | Trạng thái |
|----------|------------|
| Backend rollup 5 cấp (`recalculate_project`) | ✅ |
| WBS API `GET /projects/{id}/wbs-tree/` | ✅ |
| Signals debounced + bỏ double recalc trên delete ViewSet | ✅ |
| Task pagination đầy đủ (frontend `getAllPaginatedData`) | ✅ |
| Workspace: bỏ KH %, Lệch, Giờ KH; thêm **Số ngày**, **Còn lại** | ✅ |
| Gantt auto-fit timeline + virtual rows (dọc) | ✅ |
| `duration_days`, `elapsed_days`, `remaining_days` trên WBS API | ✅ |
| KPI Planned/Actual/Variance/SPI trên tab **Tổng quan** | ✅ |

### 1.2. Chênh lệch so với Design v2 (cần điều chỉnh Sprint 2)

| Vấn đề | Hiện trạng Sprint 1 | Hướng Sprint 2 |
|--------|---------------------|----------------|
| **Progress rollup priority** | Duration → weight → average | **Strategy Pattern:** effort → duration → manual_weight → average |
| **Schedule Engine** | Chưa có; `dependencies: []` stub | FS + Auto Shift + Manual/Auto mode |
| **Export** | `full-report` + client `buildWbsTree.js` | Chưa thống nhất — Sprint 4 |
| **Gantt Zoom** | Chưa có (đúng ưu tiên) | Sprint 3 |

---

## 2. Quyết định kiến trúc (v2 — thống nhất)

### 2.1. Progress Engine — Strategy Pattern

**Mục tiêu:** Một engine, nhiều chiến lược trọng số; đổi thứ tự ưu tiên bằng **cấu hình** (project-level hoặc system default), không sửa code khi thêm Earned Value / Resource.

#### Thứ tự ưu tiên (mặc định)

```
1. planned_effort   → effort-weighted rollup
2. duration         → duration-weighted rollup
3. manual_weight    → weight field (weight_override=true hoặc weight > 0 thủ công)
4. average          → arithmetic mean (fallback cuối)
```

#### Kiến trúc đề xuất

```
backend/app/services/progress/
├── __init__.py
├── strategies.py          # EffortStrategy, DurationStrategy, ManualWeightStrategy, AverageStrategy
├── rollup_engine.py       # ProgressRollupEngine — chọn strategy theo config
├── planned_progress.py    # (move từ project_planned_progress.py)
└── config.py              # DEFAULT_ROLLUP_PRIORITY, resolve_project_config(project)
```

**Interface strategy (conceptual):**

```python
class RollupWeightStrategy(Protocol):
    name: str
    def can_apply(self, children: Sequence[Mapping]) -> bool: ...
    def rollup(self, children: Sequence[Mapping], value_key: str = "progress_percent") -> int: ...
```

**Engine logic:**

```python
def rollup_progress(children, *, config=None):
    for strategy in resolve_strategies(config):
        if strategy.can_apply(children):
            return strategy.rollup(children)
    return 0
```

**Cấu hình (Phase Sprint 2 — không cần UI phức tạp):**

| Nguồn | Field | Giá trị |
|-------|-------|---------|
| `projects.rollup_strategy` | VARCHAR | `default` (dùng priority trên) / tương lai: `earned_value` |
| System env | `PM_ROLLUP_PRIORITY` | JSON list override (optional) |

**Planned progress rollup:** Giữ duration-weighted (schedule-based) — **tách biệt** với actual progress strategy (đúng nghiệp vụ: planned = theo lịch, actual = theo effort/duration).

**Migration Sprint 2 (Progress refactor):** Không bắt buộc thêm cột — chỉ refactor code + test. Optional: `projects.rollup_strategy VARCHAR(32) DEFAULT 'default'`.

#### So sánh phương án (đã chọn)

| Phương án | Ưu | Nhược | Quyết định |
|-----------|-----|-------|------------|
| Duration-only (Sprint 1 tạm) | Đơn giản | Lệch khi có effort nhưng task ngắn | ❌ Thay bằng Strategy |
| Effort-first + fallbacks | Chuẩn bị EV/Resource; PM nhập effort khi cần | Cần refactor Sprint 1 | ✅ |
| MS Project multi % types | Linh hoạt | Quá phức tạp cho user | ❌ |

---

### 2.2. Workspace (xác nhận — đã triển khai Sprint 1)

#### Cột hiển thị

| Cột | Nguồn | Editable |
|-----|-------|----------|
| Tên công việc / Giai đoạn | WBS API | Leaf/summary theo quyền |
| Người phụ trách | Task assignment | Task/subtask |
| Bắt đầu / Kết thúc | DB dates | Leaf task (non-rollup) |
| **Số ngày** | `duration_days` computed | Read-only |
| **% HT** | `progress_percent` | Leaf task |
| **Còn lại** | `remaining_days` + logic quá hạn | Read-only |
| Trạng thái | `status` | Theo node type |

#### Không hiển thị trên grid (chuyển Dashboard)

- KH % (`planned_progress`)
- Lệch (`variance_percent`)
- Giờ KH (`planned_effort`) — nhập qua modal task (Sprint 2 bổ sung field modal nếu chưa có)

**Lý do:** Bảng gọn, trực quan; Ban GĐ xem KPI tổng hợp tab **Tổng quan** (`DashboardScheduleKpi`).

---

### 2.3. Gantt — ưu tiên Timeline trước Zoom

**Sprint 2:** Không làm Zoom.

**Sprint 3 — Timeline Header:**

| Yêu cầu | Mô tả |
|---------|-------|
| Hierarchy | **Năm → Tháng → Tuần → Ngày** (4 hàng header) |
| Cuối tuần | Highlight Thứ 7, CN |
| Today line | Giữ nguyên |
| Holiday-ready | Interface `TimelineCalendarProvider` — Sprint 3 stub, Sprint 5+ implement |
| Zoom | Sprint 3 sau khi header ổn định: Day / Week / Month |
| Horizontal virtual | Sprint 3 — chỉ render cột ngày trong viewport |

**Không làm:** 5 mức zoom kiểu MS Project (Quarter/Year bar) trừ khi user yêu cầu sau UAT.

---

### 2.4. Export — Single Source of Truth

**Quy tắc bắt buộc (Sprint 4):**

```
Workspace UI  ──┐
PDF Export    ──┼──► GET /api/projects/{id}/wbs-tree/  (+ query params)
Excel Export  ──┘
```

| Cấm | Lý do |
|-----|-------|
| `buildWbsTreeFromReport()` riêng cho PDF | Duplicate logic, lệch Workspace |
| `GET /full-report/` làm nguồn Gantt export | Chỉ dùng metadata/KPI phụ; tree lấy từ `wbs-tree` |

**`full-report` vai trò mới:** Project meta, KPI tổng hợp, danh sách assignments — **không** build cây WBS client-side.

---

### 2.5. Schedule Engine (ưu tiên cao nhất — Sprint 2)

**Mục tiêu nghiệp vụ:** Ở chế độ **Auto Schedule**, khi thay đổi ngày bất kỳ thực thể **Project → Phase → Item → Task**, hệ thống tự dịch chuyển các thành phần phụ thuộc theo FS.

#### Phạm vi Sprint 2

| Tính năng | Sprint 2 | Ghi chú |
|-----------|----------|---------|
| **Multi-level scheduling** | ✅ | Dependency và Auto Shift trên **project, phase, item, task** |
| **Dependency FS** | ✅ | Finish-to-Start; `lag_days` |
| **Cycle Detection** | ✅ | **Backend bắt buộc** trước khi lưu dependency |
| **Duration preserved** | ✅ | Shift giữ `duration_days` trên task |
| **Auto Shift Successor** | ✅ | Forward pass topological |
| **Impact Summary** | ✅ | Trong response preview/apply |
| **Schedule Log (Audit)** | ✅ | Mọi preview + apply |
| **Manual Schedule** | ✅ | Default — không cascade |
| SS / FF / SF | ❌ | Sprint sau |
| Critical Path | ❌ | Sprint 5 |
| Baseline | ❌ | Sprint 5 |

#### (Điều kiện PO #1) Hỗ trợ đầy đủ 4 cấp

| Entity | Start field | Finish field | Shift behavior |
|--------|-------------|--------------|----------------|
| `project` | `start_date` | `planned_end_date` | Dịch project dates; cập nhật `planned_end_date` project |
| `phase` | `start_date` | `planned_end_date` | Dịch phase + **toàn bộ task thuộc phase** cùng delta |
| `item` | `start_date` | `planned_end_date` | Dịch item + **toàn bộ task thuộc item** cùng delta |
| `task` | `start_date` | `due_date` | Dịch start/finish giữ duration |

Dependency model **đa cấp** (`project_schedule_dependencies`):

```
predecessor_type + predecessor_id  →  successor_type + successor_id
(Ví dụ: phase:10 → phase:11, item:5 → task:60, task:50 → task:51)
```

#### (Điều kiện PO #2) Cycle Detection

- Thực hiện tại **Backend** trong `dependency_graph.py` trước mọi `INSERT/UPDATE`.
- Thuật toán: thêm cạnh `pred → succ`; nếu tồn tại đường `succ → … → pred` → **reject 400** `{ "error": "circular_dependency", "cycle": [...] }`.
- API validate độc lập: `POST /projects/{id}/dependencies/validate/`.

#### (Điều kiện PO #3) Impact Summary (Preview & Apply response)

```json
{
  "impact_summary": {
    "tasks_affected": 12,
    "phases_affected": 2,
    "items_affected": 3,
    "project_end_old": "2026-12-31",
    "project_end_new": "2027-01-15",
    "project_end_delta_days": 15,
    "total_shift_days": 47
  },
  "changes": [ "..."]
}
```

| Field | Ý nghĩa |
|-------|---------|
| `tasks_affected` | Số task có ngày thay đổi |
| `phases_affected` | Số phase có ngày thay đổi |
| `items_affected` | Số item có ngày thay đổi |
| `project_end_old/new` | `planned_end_date` trước/sau mô phỏng |
| `project_end_delta_days` | Chênh ngày kết thúc dự án |
| `total_shift_days` | Tổng \|delta\| calendar days trên mọi thay đổi |

#### (Điều kiện PO #4) Schedule Log (Audit)

Bảng `project_schedule_logs` — ghi **preview** (`committed=false`) và **apply** (`committed=true`):

| Field | Mô tả |
|-------|-------|
| `created_at` | Thời gian |
| `triggered_by_id` | User thực hiện |
| `action` | `preview` \| `apply` \| `manual_date_change` |
| `trigger_entity_type/id` | Đối tượng kích hoạt |
| `trigger_field` | `start_date`, `planned_end_date`, `due_date` |
| `changes_json` | Chi tiết từng thay đổi + `shift_days` + `reason` |
| `impact_summary_json` | Impact Summary |
| `committed` | Đã ghi DB dates hay chỉ preview |

#### Kiến trúc Schedule Engine (thuần lịch — không gọi Progress)

```
backend/app/services/schedule/
├── entity_dates.py        # Đọc/ghi dates 4 cấp
├── dependency_graph.py    # DAG + cycle detection (DFS)
├── fs_constraint.py       # FS: succ.start >= pred.finish + lag + 1
├── forward_scheduler.py   # Forward pass multi-level
└── schedule_engine.py     # preview() / apply() — chỉ dates
```

#### (Điều kiện PO #5) Project Orchestrator — tách Engine

**Progress Engine** và **Schedule Engine** **không import lẫn nhau**.

```
backend/app/services/project_orchestrator.py
```

Luồng điều phối:

```
User action (Auto mode)
        ↓
ProjectOrchestrator.preview_schedule_change()
        → ScheduleEngine.preview()          # chỉ tính dates
        → ScheduleLog.write(preview)        # audit
        ↓
User confirm
        ↓
ProjectOrchestrator.apply_schedule_change()  [@transaction.atomic]
        1. ScheduleEngine.apply()            # persist dates
        2. ScheduleLog.write(apply)
        3. recalculate_project()             # Progress Engine
        ↓
Response: changes + impact_summary + rollup snapshot
```

Dashboard đồng bộ qua `recalculate_project()` + client refresh `wbs-tree` / `dashboard` — **không** embed logic dashboard trong orchestrator.

#### Luồng nghiệp vụ (Auto mode)

```
User sửa planned_end_date Phase A
        ↓
POST /projects/{id}/schedule/preview/
        ↓
Orchestrator → ScheduleEngine.forward_pass()
        ↓
Response: impact_summary + changes[]
        ↓
User xác nhận → POST /schedule/apply/
        ↓
Orchestrator: apply dates → log → recalculate progress
```

**Manual mode:** PATCH dates trực tiếp; orchestrator chỉ ghi log `manual_date_change` (optional) + signal recalculate.

#### Database Sprint 2

**Migration `0068_project_schedule_engine.py`:**

| Bảng / Cột | Mô tả |
|------------|-------|
| `project_schedule_dependencies` | Multi-level pred/succ + FS + lag |
| `projects.schedule_mode` | `manual` \| `auto` |
| `projects.rollup_strategy` | `default` (Progress Strategy config) |
| `project_schedule_logs` | Audit đầy đủ |

**Không tạo** baseline tables trong Sprint 2 (dời Sprint 5).

#### API Sprint 2

| Method | Endpoint | Mô tả |
|--------|----------|-------|
| GET | `/api/projects/{id}/dependencies/` | List FS links |
| POST | `/api/project-task-dependencies/` | Create FS (validate cycle) |
| DELETE | `/api/project-task-dependencies/{id}/` | Remove link |
| POST | `/api/projects/{id}/schedule/preview/` | Preview auto shift |
| POST | `/api/projects/{id}/schedule/apply/` | Commit shift |
| PATCH | `/api/projects/{id}/` | `{ "schedule_mode": "auto" }` |

**WBS API mở rộng:** `dependencies[]` populated; node optional `predecessor_ids[]`.

#### Frontend Sprint 2

| Component | Mô tả |
|-----------|-------|
| `ScheduleModeToggle.jsx` | Manual / Auto trên toolbar Workspace |
| `DependencyLinkModal.jsx` | Chọn predecessor → successor (FS) — đơn giản, không drag phức tạp Sprint 2 |
| `SchedulePreviewModal.jsx` | Bảng thay đổi → Áp dụng / Hủy |
| `ProjectDetail.jsx` | Khi Auto + đổi date → preview trước khi save |

**Gantt arrows:** Sprint 3 (cùng timeline header) — Sprint 2 chỉ CRUD dependency + preview list.

---

## 3. Lộ trình Sprint mới

```
Sprint 1 ✅  Foundation (rollup, WBS API, workspace UX, virtual rows dọc)
    │
Sprint 2 ✅  Progress Strategy + Schedule Engine (FS, Auto Shift, Manual/Auto)
    │
Pre-S3       Production Stability (transaction, concurrency, async-ready, events, engine interface)
    │
Sprint 3     Gantt UI (timeline header, weekend, today, arrows, bars, milestone)
    │
Sprint 4     Horizontal Virtual Timeline + Lazy Render + Zoom
    │
Sprint 5     PDF / Excel / Multi-page Report (single wbs-tree source)
    │
Sprint 6     Baseline + Critical Path
    │
Sprint 7     Resource Utilization + Earned Value (SPI/CPI)
```

---

## 3.0. Pre-Sprint 3 — Production Stability (bắt buộc trước Sprint 3)

**Mục tiêu:** Dữ liệu nhất quán, an toàn đồng thời, sẵn sàng scale — không chỉ bổ sung tính năng.

| # | Yêu cầu | Triển khai |
|---|---------|------------|
| P1 | **Transaction** — Apply → Recalculate → Dashboard → Log trong **một** `@transaction.atomic`; rollback toàn bộ nếu lỗi | `project_orchestrator.apply_schedule_change()` |
| P2 | **Concurrency** — Optimistic lock `projects.version`; API 409 + frontend reload | Migration 0069, `project_concurrency.py`, `projectConflict.js` |
| P3 | **Async Recalculate** — Project nhỏ sync; project lớn queue-ready (Celery chưa wire) | `RecalculateExecutor`, `PM_RECALC_SYNC_MAX_TASKS`, `PM_RECALC_ASYNC_BACKEND` |
| P4 | **Domain Event** — `ProjectUpdatedEvent` sau apply thành công (`on_commit`) | `project_events.py` — Dashboard/KPI/Notification/Mobile subscribe sau |
| P5 | **Engine Interface** — `validate()` / `preview()` / `execute()` thống nhất | `services/engines/` — Schedule, Progress; Baseline stub Sprint 6 |

**Pipeline Apply (thứ tự trong transaction):**

```
1. ScheduleEngine.execute()     — persist dates
2. RecalculateExecutor (sync)   — progress rollup
3. build_dashboard_snapshot()   — metrics nhất quán với DB
4. write_schedule_log()         — audit committed=true
5. bump_project_version()
6. on_commit → ProjectUpdatedEvent
```

**API bổ sung:**

| Endpoint | Field mới |
|----------|-----------|
| `POST .../schedule/preview/` | `project_version` (optional) → 409 nếu stale |
| `POST .../schedule/apply/` | `project_version` → 409 nếu stale; response `project_version`, `dashboard`, `async_recommended` |
| `GET .../wbs-tree/` | `version` ở root payload |

**Deploy:**

```powershell
python manage.py migrate app 0069
python manage.py test app.tests.test_project_schedule app.tests.test_project_stability app.tests.test_project_rollup
```

---

### Sprint 2 — Schedule Engine + Progress Strategy

**Mục tiêu:** Nền scheduling; dependency FS; auto shift; refactor progress engine.

| # | Backend | Frontend |
|---|---------|----------|
| 2.1 | Migration 0068: dependencies, schedule_mode, schedule_logs | — |
| 2.2 | `schedule/dependency_graph.py`, `fs_constraint.py` | — |
| 2.3 | `schedule/forward_scheduler.py`, `schedule_engine.py` | — |
| 2.4 | API dependencies + schedule preview/apply | `projectApi.js` wrappers |
| 2.5 | Refactor `progress/` Strategy Pattern | — |
| 2.6 | Tests: cycle detection, FS shift, strategy priority | — |
| 2.7 | Populate `wbs-tree.dependencies` | `ScheduleModeToggle`, `DependencyLinkModal` |
| 2.8 | — | `SchedulePreviewModal` |
| 2.9 | — | Task modal: field **Giờ KH** (planned_effort) |
| 2.10 | — | Inline date save → preview khi Auto mode |

**DoD Sprint 2:**

- [x] Tạo FS A→B; đổi finish A (Auto) → preview B dời → apply → WBS + Gantt khớp
- [x] Manual mode: đổi finish A → B không đổi
- [x] Circular dependency bị reject
- [x] Progress rollup: effort > duration > manual weight > average (unit test)
- [x] Không regression Sprint 1 workspace columns

**Effort ước lượng:** 10–14 dev-days (1 BE + 1 FE)

**Rollback:** `migrate app 0067`; revert code; `schedule_mode=manual` default → hành vi cũ

---

### Sprint 3 — Gantt UI

| # | Hạng mục |
|---|----------|
| 3.1 | Timeline Header 4 tầng: **Năm → Tháng → Tuần → Ngày** |
| 3.2 | **Weekend Highlight** |
| 3.3 | **Today Line** |
| 3.4 | **Holiday Placeholder** (`HolidayProvider` stub) |
| 3.5 | **Dependency Arrow** (SVG trên canvas Gantt) |
| 3.6 | **Milestone** marker |
| 3.7 | **Summary Bar** + **Progress Bar** trên timeline |

**DoD:** Header đọc được; weekend/today rõ; mũi tên FS; bar summary/progress khớp WBS.

**Effort:** 8–10 dev-days

---

### Sprint 4 — Horizontal Virtual + Zoom + Lazy Render

| # | Hạng mục |
|---|----------|
| 4.1 | Horizontal virtual timeline (viewport ± buffer) |
| 4.2 | Lazy render rows/columns theo viewport |
| 4.3 | Zoom Day / Week / Month (3 mức — đủ dùng) |
| 4.4 | Ant Design Table `virtual` tune nếu cần |

**DoD:** 365 ngày × 500 visible rows — scroll mượt; zoom không reload toàn tree.

**Đã triển khai (Sprint 4):**

- [x] `useVirtualRange` — vertical rows + horizontal day columns
- [x] `ganttZoom.js` + `GanttZoomControl` — Ngày / Tuần / Tháng
- [x] Header ngày lazy render (viewport ± 14 cột buffer)
- [x] `GanttGridLayers` + dependency arrows cull theo viewport ngang
- [x] Zoom lưu `sessionStorage` (`mo:gantt-zoom`)

**Effort:** 8–10 dev-days

---

### Sprint 5 — Report (PDF / Excel / Multi-page)

| # | Hạng mục |
|---|----------|
| 5.1 | Refactor `ProjectReportExport` → data từ `wbs-tree` only |
| 5.2 | Deprecate `buildWbsTreeFromReport` export path |
| 5.3 | Multi-page: chia theo tháng hoặc quý (param) |
| 5.4 | Excel `.xlsx` server-side hoặc sheetjs — cùng schema wbs-tree |
| 5.5 | `full-report` chỉ meta/KPI |

**DoD:** Sửa task trên Workspace → export PDF/Excel khớp 100%.

**Đã triển khai (Sprint 5):**

- [x] `loadProjectReportData()` — wbs-tree + dashboard KPI
- [x] PDF multi-page: theo tháng / quý / một trang
- [x] Excel `.xlsx` (SheetJS) — sheet WBS + KPI
- [x] `ProjectReportExportModal` — UI chọn định dạng
- [x] `GET /projects/{id}/report-meta/` — meta only
- [x] `buildWbsTreeFromReport` deprecated

**Effort:** 8–10 dev-days

---

### Sprint 6 — Baseline + Critical Path ✅

| # | Hạng mục | Trạng thái |
|---|----------|------------|
| 6.1 | Migration: `project_baselines`, `project_baseline_items` | ✅ |
| 6.2 | `project_baseline.py`, snapshot/activate | ✅ |
| 6.3 | `project_critical_path.py` — CPM forward/backward | ✅ |
| 6.4 | `wbs-tree?include_baseline=true`; highlight critical | ✅ |
| 6.5 | UI: BaselineModal, critical styling | ✅ |

**Deploy:**

```powershell
python manage.py migrate app 0070
python manage.py test app.tests.test_project_baseline app.tests.test_project_critical_path
```

**Effort:** 10–12 dev-days

---

### Sprint 7 — Resource + Earned Value ✅

| # | Hạng mục | Trạng thái |
|---|----------|------------|
| 7.1 | Resource utilization heatmap | ✅ |
| 7.2 | EV metrics: PV, EV, AC, SPI, CPI | ✅ |
| 7.3 | Progress strategy `earned_value` plug-in | ✅ |
| 7.4 | Dashboard mở rộng cho Ban GĐ | ✅ |

**Deploy:**

```powershell
python manage.py migrate app 0071
python manage.py test app.tests.test_project_earned_value app.tests.test_project_resource_utilization app.tests.test_project_ev_strategy
```

**Effort:** 12–15 dev-days

---

### Sprint 8 — Nhân sự & báo cáo đóng góp ✅

| # | Hạng mục | Trạng thái |
|---|----------|------------|
| 8.1 | API `GET /projects/{id}/personnel-contribution/` — hợp nhất team + Workspace assignees | ✅ |
| 8.2 | Phân rã Giai đoạn / Hạng mục / CV + giờ KH/TH + điểm weight | ✅ |
| 8.3 | Sync `started_at` / `completed_at` trên task assignment | ✅ |
| 8.4 | Tab **Nhân sự** — bảng expandable + cảnh báo workspace-only | ✅ |
| 8.5 | PDF báo cáo nhân sự (portrait A4) | ✅ |
| 8.6 | Snapshot chốt thưởng khi nghiệm thu | ⏳ Out of scope v8.0 |

**API:**

```
GET /api/projects/{id}/personnel-contribution/?as_of=YYYY-MM-DD
```

**Deploy:**

```powershell
python manage.py test app.tests.test_project_personnel_contribution app.tests.test_project_task_assignment_sync
docker-compose build --no-cache frontend nginx
docker-compose up -d
```

**Effort:** 12–16 dev-days

---

## 4. Ma trận file bị ảnh hưởng (theo Sprint)

### 4.1. Sprint 2 — Backend

| File | Vai trò | Impact |
|------|---------|--------|
| `backend/app/migrations/0068_project_schedule_engine.py` | **Mới** — dependencies, schedule_mode | High |
| `backend/app/models.py` | `ProjectTaskDependency`, `ProjectScheduleLog`, `schedule_mode` | High |
| `backend/app/services/schedule/*.py` | **Mới** — Schedule Engine | Critical |
| `backend/app/services/progress/*.py` | **Mới** — Strategy refactor (tách từ `project_progress.py`) | High |
| `backend/app/services/project_rollup.py` | Gọi ProgressRollupEngine + ScheduleEngine post-date-change | High |
| `backend/app/services/project_wbs_tree.py` | Populate `dependencies[]` | Medium |
| `backend/app/views.py` | Dependency ViewSet, schedule preview/apply | High |
| `backend/app/serializers.py` | Dependency, schedule DTOs | Medium |
| `backend/app/urls.py` | Router mới | Low |
| `backend/app/signals.py` | Optional: date change → schedule preview hook | Medium |
| `backend/app/tests/test_project_schedule.py` | **Mới** | High |
| `backend/app/tests/test_project_rollup.py` | Update strategy tests | High |

### 4.2. Sprint 2 — Frontend

| File | Vai trò | Impact |
|------|---------|--------|
| `frontend/src/pages/projects/api/projectApi.js` | schedule + dependency API | High |
| `frontend/src/pages/projects/workspace/ScheduleModeToggle.jsx` | **Mới** | Medium |
| `frontend/src/pages/projects/workspace/DependencyLinkModal.jsx` | **Mới** | Medium |
| `frontend/src/pages/projects/workspace/SchedulePreviewModal.jsx` | **Mới** | High |
| `frontend/src/pages/projects/workspace/ProjectWorkspace.jsx` | Toolbar wiring | Medium |
| `frontend/src/pages/ProjectDetail.jsx` | Auto mode date flow, task modal effort | High |
| `frontend/src/pages/projects/constants.js` | SCHEDULE_MODE, DEPENDENCY labels | Low |
| `frontend/src/pages/projects/permissions.js` | Ai được set Auto / edit dependency | Medium |

### 4.3. Sprint 3–7 (tóm tắt)

| Sprint | File chính |
|--------|------------|
| 3 | `GanttTimeline.jsx`, `ganttUtils.js`, `GanttPanel.jsx`, `DependencyArrows.jsx`, milestone/summary bars |
| 4 | `useVirtualRange.js` (horizontal), lazy render, zoom controls |
| 5 | `ProjectReportExport.jsx`, deprecate export path trong `buildWbsTree.js`, backend export service (optional) |
| 6 | `project_baseline.py`, `project_critical_path.py`, `BaselineModal.jsx`, migrations baseline |
| 7 | `project_resource_utilization.py`, `ResourceUtilizationPanel.jsx`, EV dashboard |
| 8 | `project_personnel_contribution.py`, `ProjectTeamTab.jsx`, `projectPersonnelReportHtml.js` |

### 4.4. Pre-Sprint 3 — Backend

| File | Vai trò |
|------|---------|
| `migrations/0069_project_version.py` | `projects.version` optimistic lock |
| `services/engines/` | Base interface + Schedule/Progress adapters |
| `services/project_orchestrator.py` | Atomic pipeline + on_commit event |
| `services/project_concurrency.py` | Version check / bump |
| `services/project_events.py` | `ProjectUpdatedEvent` |
| `services/project_recalc_executor.py` | Sync vs async-ready policy |
| `services/project_dashboard_sync.py` | Dashboard snapshot in transaction |
| `tests/test_project_stability.py` | Transaction rollback, concurrency, events |

---

## 5. Database Impact tổng hợp

### Sprint 2 (0068)

```sql
-- project_task_dependencies
CREATE TABLE project_task_dependencies (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  project_id BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  predecessor_id BIGINT NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
  successor_id BIGINT NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
  dependency_type VARCHAR(4) NOT NULL DEFAULT 'FS',
  lag_days INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  UNIQUE (predecessor_id, successor_id)
);

-- projects
ALTER TABLE projects ADD COLUMN schedule_mode VARCHAR(20) NOT NULL DEFAULT 'manual';
ALTER TABLE projects ADD COLUMN rollup_strategy VARCHAR(32) NOT NULL DEFAULT 'default';

-- project_schedule_logs
CREATE TABLE project_schedule_logs (...);
```

**Rollback 0068:** `migrate app 0067_merge` — xóa bảng dependency; `schedule_mode` mất; dates live không đổi.

### Pre-S3 / 0069

```sql
ALTER TABLE projects ADD COLUMN version INT UNSIGNED NOT NULL DEFAULT 1;
```

**Rollback 0069:** `migrate app 0068` — mất cột version (optimistic lock tắt).

### Sprint 6 (baseline — dự kiến)

- `project_baselines`, `project_baseline_items`, `projects.active_baseline_id`, `project_tasks.is_critical`

---

## 6. API Contract cập nhật (Sprint 2 bổ sung)

### `POST /api/projects/{id}/schedule/preview/`

**Request:**

```json
{
  "trigger": {
    "entity_type": "task",
    "entity_id": 55,
    "field": "due_date",
    "old_value": "2026-03-01",
    "new_value": "2026-03-15"
  }
}
```

**Response:**

```json
{
  "preview": true,
  "schedule_mode": "auto",
  "changes": [
    {
      "entity_type": "task",
      "entity_id": 60,
      "name": "Task B",
      "field": "start_date",
      "old_value": "2026-03-02",
      "new_value": "2026-03-16",
      "reason": "FS: predecessor task-55 finish + lag 0 + 1 day"
    }
  ],
  "affected_count": 1,
  "warnings": []
}
```

**Response 400 (manual mode):**

```json
{ "error": "manual_mode", "message": "Dự án đang ở chế độ Lịch thủ công." }
```

---

## 7. Risk Assessment (Sprint 2)

| Rủi ro | Mức | Giảm thiểu |
|--------|-----|------------|
| Auto shift sai ngày production | **High** | Preview bắt buộc; Manual default |
| Progress thay đổi sau Strategy refactor | **Medium** | Feature flag; test regression; thông báo PM |
| Circular dependency data | **Medium** | Validate on create + audit command |
| Scheduler performance 5000 tasks | **Medium** | Forward pass chỉ subgraph affected |
| User nhầm Manual/Auto | **Low** | Toggle rõ ràng + confirm modal |

---

## 8. Testing Plan (Sprint 2)

| Loại | Nội dung |
|------|----------|
| Unit | FS constraint, cycle DFS, strategy priority chain, forward pass |
| Integration | Create FS → shift → recalculate → wbs-tree dates |
| Regression | Sprint 1 workspace columns, pagination, rollup leaf edit |
| UAT | PM: tạo dependency, Auto shift 3 task; Manual không shift |
| Performance | Preview < 2s với 1000 task / 200 dependencies |

---

## 9. Checklist trước Sprint 2 Implementation

- [x] Product Owner **APPROVED có điều kiện** Design Document v2.1
- [x] Schedule Engine đa cấp Project → Phase → Item → Task
- [x] Cycle Detection backend trước khi lưu
- [x] Impact Summary trong preview/apply
- [x] Schedule Log audit (preview + apply)
- [x] Orchestrator tách Progress / Schedule Engine
- [ ] Chạy migration `0068` trên staging
- [ ] Chạy `python manage.py test app.tests.test_project_schedule app.tests.test_project_rollup`
- [ ] UAT: PM tạo FS phase→phase, Auto shift + preview

---

## 10. Out of Scope (không làm trừ khi yêu cầu mới)

| Hạng mục | Sprint dự kiến |
|----------|----------------|
| Gantt Zoom | Sprint 3 (không Sprint 2) |
| PDF/Excel unified export | Sprint 4 |
| Baseline / CPM | Sprint 5 |
| SPI/CPI / EV đầy đủ | Sprint 6 |
| MS Project import/export | Không có kế hoạch |
| SS/FF/SF dependencies | Sau Sprint 2 ổn định |

---

## Phụ lục — So sánh lộ trình cũ vs mới

| Hạng mục | Plan v1.0 | Plan v2.0 (approved direction) |
|----------|-----------|--------------------------------|
| Sprint 2 | FE SSOT + Dashboard columns | **Schedule Engine + Progress Strategy** |
| Sprint 3 | Baseline + FS | **Gantt Timeline + Zoom + Virtual** |
| Sprint 4 | Auto Schedule + CPM | **Report PDF/Excel unified** |
| Sprint 5 | — | **Baseline + Critical Path** |
| Sprint 6 | — | **Resource + EV (SPI/CPI)** |
| Progress priority | Weight / duration mixed | **Strategy: effort → duration → manual → avg** |
| Export source | Dual (full-report + client tree) | **wbs-tree only** |

---

*Tài liệu v2.0 phản ánh điều chỉnh kiến trúc sau Sprint 1. **Không triển khai Sprint 2 cho đến khi nhận APPROVED.***
