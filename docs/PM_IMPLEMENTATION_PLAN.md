# Implementation Plan — Nâng cấp Module Quản lý Dự án

**Phiên bản:** 1.0  
**Ngày:** 25/06/2026  
**Trạng thái:** Chờ review — **chưa bắt đầu development**  
**Cơ sở:** Báo cáo phân tích PM + Quyết định kiến trúc đã phê duyệt

---

## Tóm tắt quyết định kiến trúc

| # | Quyết định | Ghi chú |
|---|------------|---------|
| 1 | Backend = Single Source of Truth | FE không rollup; chỉ hiển thị / gửi thay đổi / refresh |
| 2 | `planned_effort` (gốc) + `weight` (auto, override được) | Weight = effort / Σ effort trong cùng parent |
| 3 | Planned Progress trong Phase 1 | Dashboard: Planned, Actual, Variance, SPI |
| 4 | Baseline trong Phase 2 | Snapshot riêng, nhiều baseline, chọn active |
| 5 | Dependency FS trước | SS/FF/SF → Phase 3 |
| 6 | Auto Schedule giống MS Project | Preview → xác nhận → ghi; Manual = không cascade |
| 7 | Critical Path sau Dependency FS | Không triển khai trước dependency |
| 8 | Resource Utilization Phase 2 | %, overload/underload, heatmap tuần |

---

## PHẦN 1 — Danh sách file cần sửa

### 1.1. Backend — File hiện có (sửa)

| File | Phạm vi thay đổi | Sprint |
|------|------------------|--------|
| `backend/app/models.py` | Thêm field Task (`planned_effort`, `weight`, `weight_override`, `planned_progress`, `duration_days`, `schedule_mode`, `is_critical`); thêm field Project/Phase/Item (`planned_progress`, `schedule_mode`, `active_baseline_id`); thêm model `ProjectTaskDependency`, `ProjectBaseline`, `ProjectBaselineItem`, `ProjectScheduleLog`; sửa `calculate_progress()` / `update_progress()`; delegate sang service | S1–S4 |
| `backend/app/serializers.py` | Mở rộng `ProjectTaskSerializer`, `ProjectPhaseSerializer`, `ProjectItemSerializer`, `ProjectSerializer`; thêm serializer mới cho WBS tree node, dependency, baseline, reschedule preview, resource utilization | S1–S4 |
| `backend/app/views.py` | Thêm actions: `wbs_tree`, `recalculate`, `reschedule`, `critical_path`, `resource_utilization`; mở rộng `dashboard`, `kpi_summary`, `full_report`, `workload`; thêm ViewSet dependency & baseline | S1–S4 |
| `backend/app/urls.py` | Đăng ký router mới: `project-task-dependencies`, `project-baselines` | S3 |
| `backend/app/admin.py` | Đăng ký admin cho model mới; hiển thị field mới trên Task/Phase/Project | S1, S3 |
| `backend/app/apps.py` | Import `signals` trong `ready()` | S1 |
| `backend/app/backup_views.py` | Thêm model mới vào thứ tự backup/restore | S3 |

### 1.2. Backend — File mới (tạo)

| File | Mô tả | Sprint |
|------|-------|--------|
| `backend/app/services/project_progress.py` | Hàm rollup thống nhất: weighted / simple average fallback | S1 |
| `backend/app/services/project_planned_progress.py` | Tính `planned_progress` theo dates; variance, SPI | S1 |
| `backend/app/services/project_effort_weight.py` | Auto-calc weight từ `planned_effort`; hỗ trợ `weight_override` | S1 |
| `backend/app/services/project_rollup.py` | Rollup 5 tầng bottom-up; recalculate toàn project | S1 |
| `backend/app/services/project_wbs_tree.py` | Build cây WBS JSON cho API `wbs-tree` | S1 |
| `backend/app/services/project_dependency.py` | CRUD validation; circular check; FS constraint logic | S3 |
| `backend/app/services/project_scheduler.py` | Forward-pass reschedule; preview vs commit | S4 |
| `backend/app/services/project_critical_path.py` | CPM forward/backward pass; đánh dấu `is_critical` | S4 |
| `backend/app/services/project_resource_utilization.py` | Utilization %, overload detection, heatmap data | S4 |
| `backend/app/services/project_baseline.py` | Snapshot / restore / set active baseline | S3 |
| `backend/app/signals.py` | `post_save` / `post_delete` trên `ProjectTask` → trigger recalculate (debounced) | S1 |
| `backend/app/migrations/0066_project_progress_effort_fields.py` | Migration Phase 1 fields | S1 |
| `backend/app/migrations/0067_project_baseline_dependency.py` | Migration Phase 2: baseline + dependency tables | S3 |
| `backend/app/migrations/0068_project_schedule_fields.py` | Migration Phase 2: `schedule_mode`, `is_critical`, schedule log | S4 |
| `backend/app/tests/test_project_rollup.py` | Unit test rollup, weight, planned progress | S1 |
| `backend/app/tests/test_project_dependency.py` | Unit test FS, circular detection | S3 |
| `backend/app/tests/test_project_scheduler.py` | Unit test auto schedule preview/commit | S4 |

### 1.3. Frontend — File hiện có (sửa)

| File | Phạm vi thay đổi | Sprint |
|------|------------------|--------|
| `frontend/src/pages/ProjectDetail.jsx` | Bỏ `syncRollupToBackend`; gọi `POST /recalculate/` sau save; fetch `wbs-tree`; Dashboard KPI mới; tab Nguồn lực; modal baseline; modal reschedule preview; toggle schedule mode | S2–S4 |
| `frontend/src/pages/Projects.jsx` | KPI strip: thêm SPI, số dự án chậm; card hiển thị variance | S2 |
| `frontend/src/pages/projects/workspace/buildWbsTree.js` | **Loại bỏ** `rollupProgress`, `applyRollup` tính toán; chuyển sang map API `wbs-tree` → node shape; giữ helper display (`flattenVisibleRows`, `NODE_TYPES`, `isMetricFieldEditable`) | S2 |
| `frontend/src/pages/projects/workspace/rollupSync.js` | **Deprecated** — xóa logic PATCH rollup; có thể giữ file rỗng 1 release hoặc xóa hẳn | S2 |
| `frontend/src/pages/projects/workspace/WbsTreeTable.jsx` | Cột Planned %, Variance, Weight/Effort; read-only rollup rows; inline edit `planned_effort` | S2 |
| `frontend/src/pages/projects/workspace/ProjectWorkspace.jsx` | Toolbar: schedule mode, baseline, critical path toggle, dependency mode; wiring API mới | S3–S4 |
| `frontend/src/pages/projects/workspace/GanttPanel.jsx` | Dependency arrows; baseline bars; critical highlight; progress fill | S4 |
| `frontend/src/pages/projects/workspace/GanttBar.jsx` | Dual bar (actual + baseline); progress fill; critical border | S4 |
| `frontend/src/pages/projects/workspace/GanttTimeline.jsx` | Layer SVG cho dependency lines | S4 |
| `frontend/src/pages/projects/workspace/ganttUtils.js` | Helper baseline position, critical styling, progress fill width | S4 |
| `frontend/src/pages/projects/workspace/InlineEditCell.jsx` | Input `planned_effort` (number, decimal); weight read-only hoặc override toggle | S2 |
| `frontend/src/pages/projects/workspace/taskStatusProgress.js` | **Giữ** — sync status ↔ progress trên leaf task (input validation, không rollup) | S2 |
| `frontend/src/pages/projects/ProjectReportExport.jsx` | Dùng `wbs-tree` hoặc `full-report` đã rollup BE; thêm cột Planned %, Variance, Baseline | S2, S4 |
| `frontend/src/pages/projects/projectWorkspace.css` | Style cột mới, critical path, baseline bar, heatmap | S2–S4 |
| `frontend/src/pages/projects/constants.js` | Thêm `SCHEDULE_MODE_OPTIONS`, `DEPENDENCY_TYPE_OPTIONS`, utilization status labels | S3 |
| `frontend/src/pages/projects/permissions.js` | Quyền set baseline, reschedule, edit dependency (PM/supervisor only) | S3 |

### 1.4. Frontend — File mới (tạo)

| File | Mô tả | Sprint |
|------|-------|--------|
| `frontend/src/pages/projects/api/projectApi.js` | Wrapper API: `fetchWbsTree`, `recalculate`, `reschedulePreview`, `rescheduleCommit`, baseline CRUD, dependencies, resource utilization | S2 |
| `frontend/src/pages/projects/workspace/mapWbsTreeResponse.js` | Map response `wbs-tree` API → node shape cho WbsTreeTable/Gantt | S2 |
| `frontend/src/pages/projects/workspace/ScheduleModeToggle.jsx` | Toggle Manual / Auto trên project | S3 |
| `frontend/src/pages/projects/workspace/BaselineModal.jsx` | Tạo / chọn active baseline | S3 |
| `frontend/src/pages/projects/workspace/DependencyEditor.jsx` | UI tạo/xóa FS link (click 2 task) | S3 |
| `frontend/src/pages/projects/workspace/ReschedulePreviewModal.jsx` | Preview thay đổi ngày → Apply / Cancel | S4 |
| `frontend/src/pages/projects/workspace/DependencyArrows.jsx` | SVG arrows trên Gantt | S4 |
| `frontend/src/pages/projects/ResourceUtilizationPanel.jsx` | Heatmap tuần + bảng utilization | S4 |
| `frontend/src/pages/projects/DashboardScheduleKpi.jsx` | Cards Planned / Actual / Variance / SPI | S2 |

### 1.5. File không sửa (giữ nguyên / legacy)

| File | Lý do |
|------|-------|
| `frontend/src/pages/projects/ProjectGantt.jsx` | Legacy — không dùng; dọn ở sprint sau nếu cần |
| `frontend/src/pages/projects/ProjectCalendar.jsx` | Legacy |
| `frontend/src/pages/projects/ProjectReportsPanel.jsx` | Legacy |
| `frontend/src/pages/projects/TaskDocumentsPanel.jsx` | Không liên quan rollout |
| `frontend/src/pages/projects/buildingHelpers.js` | Không liên quan |
| `frontend/src/App.jsx` | Route không đổi |

---

## PHẦN 2 — Migration Plan

### 2.1. Migration 0066 — Phase 1: Progress & Effort (Sprint 1)

**File:** `backend/app/migrations/0066_project_progress_effort_fields.py`

#### Bảng `project_tasks` — cột mới

| Cột | Kiểu | Default | Nullable | Mô tả |
|-----|------|---------|----------|-------|
| `planned_effort` | `DECIMAL(10,2)` | NULL | YES | Giờ công kế hoạch (nguồn gốc) |
| `weight` | `INTEGER` | 0 | NO | Weight % (auto hoặc override) |
| `weight_override` | `BOOLEAN` | FALSE | NO | TRUE = PM đã sửa weight thủ công |
| `planned_progress` | `INTEGER` | 0 | NO | Cache, BE tính |
| `duration_days` | `INTEGER` | NULL | YES | Cache từ dates |

#### Bảng `project_items` — cột mới

| Cột | Kiểu | Default |
|-----|------|---------|
| `planned_progress` | `INTEGER` | 0 |

#### Bảng `project_phases` — cột mới

| Cột | Kiểu | Default |
|-----|------|---------|
| `planned_progress` | `INTEGER` | 0 |

#### Bảng `projects` — cột mới

| Cột | Kiểu | Default |
|-----|------|---------|
| `planned_progress` | `INTEGER` | 0 |

#### Xử lý dữ liệu cũ (data migration trong `RunPython`)

```
Cho mỗi project:
  1. Gọi project_rollup.recalculate(project_id) — tính lại toàn bộ progress từ tasks
  2. Gọi project_planned_progress.recalculate(project_id)
  3. Task có start_date + due_date → set duration_days = (due_date - start_date).days + 1
  4. planned_effort = NULL, weight = 0, weight_override = FALSE → fallback simple average
```

**Backward compatibility:** Dự án cũ không có effort vẫn rollup bằng simple average (giống FE hiện tại).

#### Rollback 0066

```bash
python manage.py migrate app 0065
```

- Cột mới bị xóa; dữ liệu trong cột mới mất (không ảnh hưởng cột cũ).
- `progress_percent`, `overall_progress` giữ giá trị đã sync từ FE trước migration.

---

### 2.2. Migration 0067 — Phase 2: Baseline & Dependency (Sprint 3)

**File:** `backend/app/migrations/0067_project_baseline_dependency.py`

#### Bảng mới `project_baselines`

| Cột | Kiểu | Ghi chú |
|-----|------|---------|
| `id` | BigAutoField PK | |
| `project_id` | FK → projects | CASCADE |
| `name` | VARCHAR(255) | |
| `description` | TEXT NULL | |
| `is_active` | BOOLEAN default FALSE | Chỉ 1 active/project |
| `snapshot_at` | DATETIME | |
| `created_by_id` | FK → users NULL | |
| `created_at` | DATETIME | |

**Index:** `(project_id, is_active)`

#### Bảng mới `project_baseline_items`

| Cột | Kiểu | Ghi chú |
|-----|------|---------|
| `id` | BigAutoField PK | |
| `baseline_id` | FK → project_baselines | CASCADE |
| `entity_type` | VARCHAR(20) | `phase` / `item` / `task` |
| `entity_id` | BIGINT | |
| `baseline_start` | DATE NULL | |
| `baseline_finish` | DATE NULL | |
| `baseline_duration` | INTEGER NULL | |
| `baseline_progress` | INTEGER default 0 | |
| `baseline_weight` | INTEGER default 0 | |
| `baseline_planned_effort` | DECIMAL(10,2) NULL | |

**Unique:** `(baseline_id, entity_type, entity_id)`

#### Bảng mới `project_task_dependencies`

| Cột | Kiểu | Ghi chú |
|-----|------|---------|
| `id` | BigAutoField PK | |
| `project_id` | FK → projects | CASCADE |
| `predecessor_id` | FK → project_tasks | CASCADE |
| `successor_id` | FK → project_tasks | CASCADE |
| `dependency_type` | VARCHAR(4) default `FS` | Sprint 3 chỉ cho phép FS |
| `lag_days` | INTEGER default 0 | |
| `created_at` | DATETIME | |

**Unique:** `(predecessor_id, successor_id)`  
**Check:** `predecessor_id != successor_id` (application-level + DB constraint nếu MySQL hỗ trợ)

#### Bảng `projects` — cột mới

| Cột | Kiểu | Default |
|-----|------|---------|
| `active_baseline_id` | FK → project_baselines NULL | NULL |

#### Xử lý dữ liệu cũ

- Không migrate dữ liệu — bảng mới rỗng.
- `active_baseline_id = NULL` → Gantt không hiện baseline bar.
- Không có dependency → scheduler no-op.

#### Rollback 0067

```bash
python manage.py migrate app 0066
```

- Xóa 3 bảng mới + cột `active_baseline_id`.
- Dữ liệu live (tasks, phases) **không bị ảnh hưởng**.

---

### 2.3. Migration 0068 — Phase 2: Schedule & CPM (Sprint 4)

**File:** `backend/app/migrations/0068_project_schedule_fields.py`

#### Cột mới

| Bảng | Cột | Kiểu | Default |
|------|-----|------|---------|
| `projects` | `schedule_mode` | VARCHAR(20) | `'manual'` |
| `project_phases` | `schedule_mode` | VARCHAR(20) | `'manual'` |
| `project_tasks` | `schedule_mode` | VARCHAR(20) | `'manual'` |
| `project_tasks` | `is_critical` | BOOLEAN | FALSE |

#### Bảng mới `project_schedule_logs`

| Cột | Kiểu |
|-----|------|
| `id` | BigAutoField PK |
| `project_id` | FK → projects |
| `triggered_by_id` | FK → users NULL |
| `trigger_entity_type` | VARCHAR(20) |
| `trigger_entity_id` | BIGINT |
| `changes_json` | JSON |
| `committed` | BOOLEAN |
| `created_at` | DATETIME |

#### Xử lý dữ liệu cũ

- Tất cả `schedule_mode = 'manual'` → hành vi giống hiện tại (không auto cascade).
- `is_critical = FALSE` cho mọi task.

#### Rollback 0068

```bash
python manage.py migrate app 0067
```

---

### 2.4. Thứ tự chạy migration Production

```
0065 (đã có) → 0066 → 0067 → 0068
```

**Lưu ý:** Có thể deploy 0066 độc lập (Phase 1) trước khi deploy 0067/0068 (Phase 2).

---

## PHẦN 3 — API Contract

### 3.1. `GET /api/projects/{id}/wbs-tree/`

**Mục đích:** Trả cây WBS đầy đủ đã rollup từ Backend. Frontend chỉ map và hiển thị.

**Query params:**

| Param | Kiểu | Mặc định | Mô tả |
|-------|------|----------|-------|
| `include_baseline` | boolean | false | Gắn baseline dates nếu có active baseline |
| `as_of` | date (ISO) | today | Ngày tính planned_progress |

**Response 200:**

```json
{
  "project_id": 1,
  "schedule_mode": "manual",
  "active_baseline_id": null,
  "as_of": "2026-06-25",
  "tree": {
    "key": "project-1",
    "node_type": "project",
    "entity_id": 1,
    "name": "DA-001 — Nhà máy ABC",
    "depth": 0,
    "is_summary": true,
    "show_gantt_bar": false,
    "is_rollup": true,
    "start_date": "2026-01-01",
    "finish_date": "2026-12-31",
    "progress_percent": 42,
    "planned_progress": 50,
    "variance_percent": -8,
    "spi": 0.84,
    "status": "in_progress",
    "weight": null,
    "planned_effort": null,
    "assignees": "",
    "baseline_start": null,
    "baseline_finish": null,
    "is_critical": false,
    "children": [
      {
        "key": "phase-10",
        "node_type": "phase",
        "entity_id": 10,
        "name": "Giai đoạn 1",
        "depth": 1,
        "is_summary": false,
        "show_gantt_bar": true,
        "is_rollup": true,
        "start_date": "2026-01-01",
        "finish_date": "2026-01-31",
        "progress_percent": 60,
        "planned_progress": 55,
        "variance_percent": 5,
        "spi": 1.09,
        "status": "in_progress",
        "weight": 40,
        "planned_effort": null,
        "assignees": "",
        "baseline_start": null,
        "baseline_finish": null,
        "is_critical": false,
        "children": []
      }
    ]
  },
  "dependencies": [],
  "generated_at": "2026-06-25T10:30:00+07:00"
}
```

**Response 404:** Project không tồn tại.  
**Quyền:** User có quyền xem project (giống `GET /projects/{id}/`).

---

### 3.2. `POST /api/projects/{id}/recalculate/`

**Mục đích:** Trigger rollup toàn bộ project sau khi FE lưu thay đổi leaf (task/subtask).

**Request body (optional):**

```json
{
  "scope": "full",
  "trigger": {
    "entity_type": "task",
    "entity_id": 55
  }
}
```

| Field | Giá trị | Mô tả |
|-------|---------|-------|
| `scope` | `full` (default) / `subtree` | `subtree` = chỉ nhánh từ task cha trở lên (tối ưu) |

**Response 200:**

```json
{
  "project_id": 1,
  "recalculated": true,
  "overall_progress": 42,
  "planned_progress": 50,
  "variance_percent": -8,
  "spi": 0.84,
  "affected_entities": [
    { "entity_type": "task", "entity_id": 55, "progress_percent": 80 },
    { "entity_type": "item", "entity_id": 20, "progress_percent": 65 },
    { "entity_type": "phase", "entity_id": 10, "progress_percent": 60 },
    { "entity_type": "project", "entity_id": 1, "overall_progress": 42 }
  ],
  "weights_recalculated": [
    { "entity_type": "task", "entity_id": 55, "planned_effort": 100, "weight": 67, "weight_override": false }
  ]
}
```

**Response 409:** Đang có recalculate khác chạy (lock).  
**Side effect:** Ghi DB — cập nhật `progress_percent`, `planned_progress`, `weight` (nếu không override), `overall_progress`.

**Thay thế:** `syncRollupToBackend()` trên Frontend.

---

### 3.3. Planned Progress — embedded trong các API

Không có endpoint riêng. `planned_progress`, `variance_percent`, `spi` được trả trong:

| API | Field mới |
|-----|-----------|
| `GET /api/projects/{id}/wbs-tree/` | Mọi node |
| `GET /api/projects/{id}/dashboard/` | Trong `stats` |
| `GET /api/projects/kpi-summary/` | `avg_planned_progress`, `avg_spi`, `behind_schedule_count` |
| `GET /api/projects/{id}/full-report/` | Trong `project`, `phases`, `tasks_flat` |
| `GET /api/projects/` (list) | `planned_progress`, `variance_percent`, `spi` trên mỗi project |

#### `GET /api/projects/{id}/dashboard/` — Response mở rộng

```json
{
  "project": { "...": "..." },
  "stats": {
    "overall_progress": 42,
    "planned_progress": 50,
    "variance_percent": -8,
    "spi": 0.84,
    "schedule_status": "behind",
    "phases_total": 3,
    "phases_completed": 0,
    "items_total": 12,
    "items_completed": 2,
    "tasks_total": 45,
    "tasks_completed": 10,
    "tasks_in_progress": 20,
    "tasks_overdue": 5,
    "assignments_count": 8,
    "days_remaining": 189
  },
  "phases": [
    {
      "id": 10,
      "name": "Giai đoạn 1",
      "progress": 60,
      "planned_progress": 55,
      "variance_percent": 5,
      "spi": 1.09,
      "status": "in_progress",
      "items_total": 4,
      "items_completed": 1
    }
  ]
}
```

**`schedule_status` enum:** `ahead` (variance > +5), `on_track` (-5 ≤ variance ≤ +5), `behind` (variance < -5).

#### Công thức (Backend only)

```
planned_progress (leaf) = elapsed_days / total_days × 100
  where elapsed = clamp(today - start_date, 0, total_days)
        total_days = finish_date - start_date (min 1)

variance_percent = actual_progress - planned_progress
spi = actual / planned  (if planned > 0, else null)

rollup planned_progress (parent) = duration-weighted average of children
```

---

### 3.4. Dependency API (FS only — Sprint 3)

#### `GET /api/projects/{id}/dependencies/`

**Response 200:**

```json
{
  "project_id": 1,
  "dependencies": [
    {
      "id": 1,
      "predecessor_id": 50,
      "predecessor_name": "Task A",
      "successor_id": 51,
      "successor_name": "Task B",
      "dependency_type": "FS",
      "lag_days": 0
    }
  ]
}
```

#### `POST /api/project-task-dependencies/`

**Request:**

```json
{
  "project": 1,
  "predecessor": 50,
  "successor": 51,
  "dependency_type": "FS",
  "lag_days": 0
}
```

**Response 201:** Object dependency đầy đủ.

**Response 400:**

```json
{
  "error": "circular_dependency",
  "message": "Thêm liên kết này tạo vòng lặp phụ thuộc.",
  "cycle": [50, 51, 52, 50]
}
```

**Validation:**
- `predecessor` và `successor` cùng `project_id`
- `predecessor != successor`
- Không tạo cycle (DFS)
- Sprint 3: `dependency_type` phải là `FS` (reject SS/FF/SF với 400)

#### `PATCH /api/project-task-dependencies/{id}/`

**Request:** `{ "lag_days": 2 }`  
**Response 200:** Object updated.

#### `DELETE /api/project-task-dependencies/{id}/`

**Response 204.**

#### `POST /api/projects/{id}/validate-dependencies/`

**Response 200:**

```json
{
  "valid": true,
  "cycles": [],
  "orphan_dependencies": []
}
```

---

### 3.5. Baseline API (Sprint 3)

#### `GET /api/projects/{id}/baselines/`

**Response 200:**

```json
{
  "project_id": 1,
  "active_baseline_id": 3,
  "baselines": [
    {
      "id": 3,
      "name": "Baseline tháng 1/2026",
      "description": "Kế hoạch gốc",
      "is_active": true,
      "snapshot_at": "2026-01-15T09:00:00+07:00",
      "created_by_name": "Nguyễn Văn A",
      "item_count": 57
    }
  ]
}
```

#### `POST /api/projects/{id}/baselines/`

**Request:**

```json
{
  "name": "Baseline tháng 6/2026",
  "description": "Sau điều chỉnh scope",
  "set_active": true
}
```

**Response 201:**

```json
{
  "id": 4,
  "name": "Baseline tháng 6/2026",
  "is_active": true,
  "snapshot_at": "2026-06-25T10:00:00+07:00",
  "items_created": 57
}
```

**Side effect:** Snapshot toàn bộ phase/item/task dates + progress + weight/effort vào `project_baseline_items`. **Không sửa** dữ liệu live.

#### `GET /api/projects/{id}/baselines/{bid}/`

**Response 200:** Baseline metadata + `items[]` với so sánh live vs baseline.

```json
{
  "id": 3,
  "name": "Baseline tháng 1/2026",
  "items": [
    {
      "entity_type": "task",
      "entity_id": 50,
      "entity_name": "Task A",
      "baseline_start": "2026-01-01",
      "baseline_finish": "2026-01-15",
      "live_start": "2026-01-01",
      "live_finish": "2026-01-20",
      "start_variance_days": 0,
      "finish_variance_days": 5
    }
  ]
}
```

#### `POST /api/projects/{id}/baselines/{bid}/set-active/`

**Response 200:** `{ "active_baseline_id": 3 }`  
**Side effect:** `is_active=false` cho baseline cũ; `is_active=true` cho baseline mới; cập nhật `projects.active_baseline_id`.

#### `DELETE /api/projects/{id}/baselines/{bid}/`

**Response 204.**  
**Ràng buộc:** Không xóa nếu là active baseline (phải set active khác trước).

---

### 3.6. Auto Schedule API (Sprint 4)

#### `POST /api/projects/{id}/schedule/reschedule/`

**Request:**

```json
{
  "trigger": {
    "entity_type": "phase",
    "entity_id": 10,
    "field": "planned_end_date",
    "old_value": "2026-01-31",
    "new_value": "2026-02-15"
  },
  "preview": true
}
```

| Field | Mô tả |
|-------|-------|
| `preview` | `true` = chỉ tính, không ghi DB; `false` = commit thay đổi |
| `trigger.entity_type` | `task` / `phase` |
| `trigger.field` | `start_date`, `planned_end_date`, `due_date` |

**Response 200 (preview):**

```json
{
  "preview": true,
  "schedule_mode": "auto",
  "changes": [
    {
      "entity_type": "phase",
      "entity_id": 11,
      "name": "Giai đoạn 2",
      "field": "start_date",
      "old_value": "2026-02-01",
      "new_value": "2026-02-16",
      "reason": "FS dependency from phase-10 finish + 1 day"
    },
    {
      "entity_type": "task",
      "entity_id": 60,
      "name": "Task X",
      "field": "due_date",
      "old_value": "2026-02-28",
      "new_value": "2026-03-15",
      "reason": "FS successor cascade"
    }
  ],
  "affected_count": 12,
  "warnings": []
}
```

**Response 200 (commit):** Giống preview + `"committed": true`, `"log_id": 5`.  
**Response 400:** `schedule_mode=manual` → `{ "error": "manual_mode", "message": "..." }`  
**Side effect (commit):** Cập nhật dates; gọi `recalculate`; ghi `project_schedule_logs`.

#### `GET /api/projects/{id}/schedule/critical-path/`

**Response 200:**

```json
{
  "project_id": 1,
  "critical_tasks": [
    { "id": 50, "name": "Task A", "total_float": 0 },
    { "id": 51, "name": "Task B", "total_float": 0 }
  ],
  "critical_phases": [
    { "id": 10, "name": "Giai đoạn 1" }
  ],
  "project_duration_days": 365,
  "calculated_at": "2026-06-25T10:30:00+07:00"
}
```

---

### 3.7. Resource Utilization API (Sprint 4)

#### `GET /api/projects/{id}/resource-utilization/`

**Query params:**

| Param | Mặc định | Mô tả |
|-------|----------|-------|
| `start_date` | Đầu tuần hiện tại | ISO date |
| `weeks` | 4 | Số tuần hiển thị heatmap |

**Response 200:**

```json
{
  "project_id": 1,
  "capacity_hours_per_week": 40,
  "period": {
    "start_date": "2026-06-23",
    "end_date": "2026-07-20",
    "weeks": 4
  },
  "users": [
    {
      "user_id": 5,
      "full_name": "Nguyễn Văn A",
      "overall_utilization_percent": 85,
      "status": "normal",
      "active_tasks": 6,
      "overdue_tasks": 1,
      "weekly": [
        {
          "week_start": "2026-06-23",
          "assigned_hours": 34,
          "capacity_hours": 40,
          "utilization_percent": 85,
          "status": "normal",
          "tasks": [
            { "task_id": 50, "name": "Task A", "hours": 20 }
          ]
        }
      ]
    },
    {
      "user_id": 8,
      "full_name": "Trần Thị B",
      "overall_utilization_percent": 120,
      "status": "overloaded",
      "weekly": []
    }
  ],
  "heatmap": {
    "week_labels": ["23/06", "30/06", "07/07", "14/07"],
    "rows": [
      { "user_id": 5, "values": [85, 90, 75, 80] },
      { "user_id": 8, "values": [120, 110, 95, 100] }
    ]
  }
}
```

**`status` enum:**

| Giá trị | Điều kiện |
|---------|-----------|
| `overloaded` | utilization > 100% |
| `normal` | 80% ≤ utilization ≤ 100% |
| `underloaded` | utilization < 80% |

**Công thức hours/task/tuần:**

```
task_hours_in_week = planned_effort × overlap_days(task, week) / task_duration_days
  (nếu planned_effort NULL → default 8h/ngày × overlap_days)
```

#### `GET /api/projects/workload/` — mở rộng (backward compatible)

Thêm field vào mỗi user object:

```json
{
  "user_id": 5,
  "full_name": "...",
  "active_tasks": 6,
  "overdue_tasks": 1,
  "utilization_percent": 85,
  "status": "normal"
}
```

Field cũ giữ nguyên — không breaking change.

---

### 3.8. Task PATCH — mở rộng (Sprint 1)

#### `PATCH /api/project-tasks/{id}/`

**Request thêm field:**

```json
{
  "planned_effort": 100,
  "weight_override": false,
  "weight": 67
}
```

**Logic:**
- Nếu gửi `planned_effort` → auto recalc `weight` trong siblings (trừ khi `weight_override=true`)
- Nếu gửi `weight` + `weight_override=true` → giữ weight thủ công
- Sau save → signal trigger `recalculate`

**Response:** Task object đầy đủ + optional `rollup_triggered: true`.

---

## PHẦN 4 — Rollout Plan (Production)

### Bước 1 — Deploy DB

| # | Hành động | Chi tiết |
|---|-----------|----------|
| 1.1 | Backup database | Full backup MySQL trước migration |
| 1.2 | Maintenance window | Thông báo PM: read-only 15–30 phút (chỉ khi chạy data migration 0066) |
| 1.3 | Chạy migration | `python manage.py migrate app 0066` (Phase 1) |
| 1.4 | Verify schema | Kiểm tra cột mới: `SHOW COLUMNS FROM project_tasks` |
| 1.5 | Chạy data migration | Rollup toàn bộ project — script `recalculate_all_projects` (management command) |
| 1.6 | Spot check | So sánh 3–5 project: `overall_progress` trước/sau migration (chênh lệch chấp nhận được nếu trước đó FE/BE lệch) |

**Phase 2 (sau Sprint 3–4):** Lặp lại với `0067`, `0068` — ít rủi ro hơn vì chỉ thêm bảng mới.

---

### Bước 2 — Deploy Backend

| # | Hành động | Chi tiết |
|---|-----------|----------|
| 2.1 | Deploy code Backend | Branch release, không có breaking API removals |
| 2.2 | Restart Gunicorn/uWSGI | |
| 2.3 | Smoke test API | `GET /projects/1/wbs-tree/`, `POST /projects/1/recalculate/`, `GET /projects/1/dashboard/` |
| 2.4 | Monitor logs | Watch error rate 30 phút |
| 2.5 | Feature flag (optional) | `PM_BACKEND_ROLLUP=true` env — nếu cần rollback nhanh mà không revert migration |

**Rollback Backend:** Deploy image/tag trước đó. API cũ vẫn hoạt động; field mới bị ignore bởi code cũ.

---

### Bước 3 — Deploy Frontend

| # | Hành động | Chi tiết |
|---|-----------|----------|
| 3.1 | Build production | `npm run build` |
| 3.2 | Deploy static assets | |
| 3.3 | Hard refresh / cache bust | Đảm bảo user không dùng bundle cũ (còn `rollupSync`) |
| 3.4 | Smoke test UI | Workspace load, inline edit task, dashboard KPI |

**Rollback Frontend:** Deploy bundle trước. **Lưu ý:** Bundle cũ vẫn rollup FE → có thể ghi đè BE tạm thời. Rollback FE + BE cùng lúc nếu cần.

**Thứ tự deploy khuyến nghị:** DB → Backend → Frontend (trong cùng maintenance window hoặc Backend trước Frontend tối đa 24h nếu API backward compatible).

---

### Bước 4 — Data Validation

| # | Kiểm tra | Tiêu chí pass |
|---|----------|---------------|
| 4.1 | Progress consistency | `wbs-tree` project % = `dashboard` overall_progress = `projects` list overall_progress |
| 4.2 | No FE rollup | Sửa task % → chỉ 1 request PATCH + 1 POST recalculate; không có PATCH hàng loạt phase/item |
| 4.3 | Planned progress | Dự án có dates → planned_progress > 0 |
| 4.4 | SPI sanity | Dự án đúng tiến độ → SPI ≈ 1.0; chậm → SPI < 1 |
| 4.5 | Weight auto | Nhập effort 100 + 50 → weight 67 + 33 |
| 4.6 | Weight override | Set override → đổi effort không đổi weight |
| 4.7 | PDF export | Báo cáo PDF khớp Workspace |
| 4.8 | Regression | CRUD phase/item/task/subtask, phân quyền, accept/close project |

**Script validation (management command đề xuất):**

```bash
python manage.py validate_project_progress --project-id=1
python manage.py validate_project_progress --all
```

---

### Bước 5 — User Acceptance Test (UAT)

| # | Kịch bản | Người test | Pass criteria |
|---|----------|------------|---------------|
| UAT-1 | PM mở Workspace, sửa % task lá | PM | WBS parent % cập nhật sau refresh; KPI tab khớp |
| UAT-2 | PM nhập planned_effort | PM | Weight tự tính; item % weighted đúng |
| UAT-3 | Dashboard "dự án chậm" | PM | SPI < 1, variance âm, màu đỏ hiển thị |
| UAT-4 | Xuất PDF báo cáo | PM | Có cột Planned %, Variance |
| UAT-5 | Tạo baseline | PM | Gantt hiện baseline bar; live data không đổi |
| UAT-6 | Tạo FS dependency | PM | Arrow trên Gantt; validate circular |
| UAT-7 | Auto schedule preview | PM | Sửa ngày phase → preview → apply → successors dời |
| UAT-8 | Manual mode | PM | Sửa ngày → không cascade |
| UAT-9 | Critical path | PM | Task critical highlight đỏ |
| UAT-10 | Resource heatmap | PM | Overload user hiển thị đỏ |
| UAT-11 | Observer read-only | Observer | Không sửa được; vẫn xem KPI |
| UAT-12 | Dự án cũ (không effort) | PM | Vẫn hoạt động; simple average |

**UAT Phase 1 only:** UAT-1 đến UAT-4.  
**UAT Phase 2:** UAT-5 đến UAT-12.

---

## PHẦN 5 — Risk Assessment

### 5.1. Rủi ro kỹ thuật

| ID | Rủi ro | Mức | Biện pháp giảm thiểu |
|----|--------|-----|----------------------|
| T1 | FE/BE deploy lệch pha → duplicate rollup | Cao | Deploy đồng bộ; xóa `rollupSync` trong cùng release FE |
| T2 | Signal `post_save` gây recalculate loop | Trung bình | `update_fields` + flag `_skip_recalculate`; debounce 500ms |
| T3 | Circular dependency khi import data | Trung bình | Validate API + management command audit |
| T4 | Auto schedule preview khác commit | Cao | Dùng cùng function; preview = transaction rollback |
| T5 | CPM sai khi task không có dates | Trung bình | Skip task không có dates; warning trong response |
| T6 | MySQL JSON column compatibility | Thấp | `project_schedule_logs.changes_json` — test trên MySQL version production |

### 5.2. Rủi ro dữ liệu

| ID | Rủi ro | Mức | Biện pháp giảm thiểu |
|----|--------|-----|----------------------|
| D1 | Migration 0066 thay đổi overall_progress hàng loạt | Cao | Backup trước; log before/after; thông báo PM |
| D2 | Dữ liệu cũ FE đã sync khác BE calculate | Trung bình | Data migration recalculate; document chênh lệch expected |
| D3 | Weight override bị ghi đè khi recalculate | Trung bình | Check `weight_override` flag trước auto-calc |
| D4 | Baseline snapshot thiếu entity mới tạo sau snapshot | Thấp | Baseline là point-in-time; UI hiển thị "không có baseline data" |
| D5 | Rollback migration mất planned_effort đã nhập | Trung bình | Backup + chỉ rollback khi chưa có user nhập effort |

### 5.3. Rủi ro hiệu năng

| ID | Rủi ro | Mức | Biện pháp giảm thiểu |
|----|--------|-----|----------------------|
| P1 | `recalculate` full project >500 tasks chậm | Trung bình | `scope=subtree`; bulk update; benchmark <2s cho 500 tasks |
| P2 | `wbs-tree` query N+1 | Trung bình | `prefetch_related` phases/items/tasks/subtasks/assignments |
| P3 | Auto schedule cascade lớn | Cao | Preview không lock DB; commit batch trong 1 transaction |
| P4 | Resource heatmap 50 users × 12 weeks | Thấp | Cache 5 phút; paginate users |
| P5 | Data migration 0066 trên production lớn | Trung bình | Chạy off-peak; batch 50 projects/lần |

---

## PHẦN 6 — Sprint Planning

**Giả định:** 1 Sprint = 2 tuần (10 ngày làm việc). Team: 1 Backend + 1 Frontend (có thể song song).

---

### Sprint 1 — Backend Rollup Engine (Phase 1 core)

**Mục tiêu:** Backend tính được progress 5 tầng, planned progress, auto weight từ effort. API `wbs-tree` và `recalculate` hoạt động.

| # | Công việc | File ảnh hưởng |
|---|-----------|----------------|
| 1.1 | Tạo `project_progress.py` — unified rollup formula | `services/project_progress.py` |
| 1.2 | Tạo `project_effort_weight.py` | `services/project_effort_weight.py` |
| 1.3 | Tạo `project_planned_progress.py` | `services/project_planned_progress.py` |
| 1.4 | Tạo `project_rollup.py` — 5-level chain | `services/project_rollup.py` |
| 1.5 | Tạo `project_wbs_tree.py` | `services/project_wbs_tree.py` |
| 1.6 | Migration 0066 | `migrations/0066_*.py` |
| 1.7 | Sửa models — field mới + delegate calculate | `models.py` |
| 1.8 | Tạo signals debounced recalculate | `signals.py`, `apps.py` |
| 1.9 | API `wbs-tree`, `recalculate` | `views.py`, `urls.py` |
| 1.10 | Mở rộng serializers | `serializers.py` |
| 1.11 | Mở rộng dashboard + kpi-summary | `views.py` |
| 1.12 | Unit tests rollup + planned progress | `tests/test_project_rollup.py` |
| 1.13 | Management command `recalculate_all_projects` | `management/commands/` |

**Tiêu chí hoàn thành (DoD):**
- [ ] `POST /recalculate/` cập nhật đúng 5 tầng trên test project có subtasks
- [ ] Không weight → simple average; có weight → weighted average
- [ ] `planned_effort` 100+50 → weight 67+33 tự động
- [ ] `weight_override=true` → không auto đổi weight
- [ ] `GET /wbs-tree/` trả JSON đúng schema
- [ ] `GET /dashboard/` có planned_progress, variance, spi, schedule_status
- [ ] Unit test pass ≥ 90% coverage trên services mới
- [ ] Migration 0066 chạy OK trên staging

---

### Sprint 2 — Frontend: SSOT + Dashboard (Phase 1 UI)

**Mục tiêu:** Frontend bỏ rollup; đọc `wbs-tree`; Dashboard hiển thị Planned/Actual/Variance/SPI.

| # | Công việc | File ảnh hưởng |
|---|-----------|----------------|
| 2.1 | Tạo `projectApi.js` | `api/projectApi.js` |
| 2.2 | Tạo `mapWbsTreeResponse.js` | `workspace/mapWbsTreeResponse.js` |
| 2.3 | Refactor `buildWbsTree.js` — bỏ rollup, giữ helpers | `buildWbsTree.js` |
| 2.4 | Deprecate `rollupSync.js` | `rollupSync.js` |
| 2.5 | Sửa `ProjectDetail.jsx` — fetch wbs-tree, POST recalculate | `ProjectDetail.jsx` |
| 2.6 | Sửa `WbsTreeTable.jsx` — cột Planned, Variance, Effort | `WbsTreeTable.jsx` |
| 2.7 | Sửa `InlineEditCell.jsx` — planned_effort input | `InlineEditCell.jsx` |
| 2.8 | Tạo `DashboardScheduleKpi.jsx` | `DashboardScheduleKpi.jsx` |
| 2.9 | Sửa `Projects.jsx` — KPI SPI, behind count | `Projects.jsx` |
| 2.10 | Sửa `ProjectReportExport.jsx` — dùng BE data | `ProjectReportExport.jsx` |
| 2.11 | CSS cột mới, màu variance | `projectWorkspace.css` |
| 2.12 | Integration test manual trên staging | — |

**Tiêu chí hoàn thành (DoD):**
- [ ] Không còn `rollupProgress()` / `applyRollup()` tính toán trên FE
- [ ] Sửa task % → PATCH + recalculate → WBS refresh khớp dashboard
- [ ] Dashboard hiển thị "Chậm tiến độ" khi SPI < 1
- [ ] Inline edit planned_effort → weight cập nhật sau refresh
- [ ] PDF export khớp Workspace
- [ ] UAT-1 đến UAT-4 pass

**Milestone:** **Phase 1 Production Release** (DB 0066 + Backend + Frontend Sprint 2).

---

### Sprint 3 — Baseline + Dependency FS (Phase 2a)

**Mục tiêu:** Snapshot baseline; tạo FS dependency; validate circular.

| # | Công việc | File ảnh hưởng |
|---|-----------|----------------|
| 3.1 | Migration 0067 | `migrations/0067_*.py` |
| 3.2 | Models baseline + dependency | `models.py` |
| 3.3 | `project_baseline.py` service | `services/project_baseline.py` |
| 3.4 | `project_dependency.py` service | `services/project_dependency.py` |
| 3.5 | Baseline + Dependency ViewSets | `views.py`, `urls.py`, `serializers.py` |
| 3.6 | Mở rộng `wbs-tree` — include dependencies, baseline dates | `project_wbs_tree.py`, `views.py` |
| 3.7 | `ScheduleModeToggle.jsx` | `workspace/ScheduleModeToggle.jsx` |
| 3.8 | `BaselineModal.jsx` | `workspace/BaselineModal.jsx` |
| 3.9 | `DependencyEditor.jsx` | `workspace/DependencyEditor.jsx` |
| 3.10 | Wire toolbar `ProjectWorkspace.jsx` | `ProjectWorkspace.jsx` |
| 3.11 | Permissions baseline/dependency | `permissions.js`, `constants.js` |
| 3.12 | Admin + backup | `admin.py`, `backup_views.py` |
| 3.13 | Unit tests dependency | `tests/test_project_dependency.py` |

**Tiêu chí hoàn thành (DoD):**
- [ ] Tạo baseline không thay đổi live dates/progress
- [ ] Set active baseline → `wbs-tree?include_baseline=true` trả baseline dates
- [ ] Tạo FS dependency giữa 2 task
- [ ] Reject circular dependency với message rõ ràng
- [ ] Reject SS/FF/SF với 400 (chưa hỗ trợ)
- [ ] UAT-5, UAT-6 pass

---

### Sprint 4 — Auto Schedule + CPM + Resource (Phase 2b)

**Mục tiêu:** Auto schedule preview/apply; critical path; resource utilization heatmap.

| # | Công việc | File ảnh hưởng |
|---|-----------|----------------|
| 4.1 | Migration 0068 | `migrations/0068_*.py` |
| 4.2 | `project_scheduler.py` | `services/project_scheduler.py` |
| 4.3 | `project_critical_path.py` | `services/project_critical_path.py` |
| 4.4 | `project_resource_utilization.py` | `services/project_resource_utilization.py` |
| 4.5 | API reschedule, critical-path, resource-utilization | `views.py` |
| 4.6 | Mở rộng workload API | `views.py` |
| 4.7 | `ReschedulePreviewModal.jsx` | `workspace/ReschedulePreviewModal.jsx` |
| 4.8 | `DependencyArrows.jsx` + Gantt layers | `GanttPanel.jsx`, `GanttBar.jsx`, `GanttTimeline.jsx`, `ganttUtils.js` |
| 4.9 | `ResourceUtilizationPanel.jsx` + tab mới | `ResourceUtilizationPanel.jsx`, `ProjectDetail.jsx` |
| 4.10 | Critical path highlight CSS | `projectWorkspace.css` |
| 4.11 | PDF export baseline + critical | `ProjectReportExport.jsx` |
| 4.12 | Unit tests scheduler + CPM | `tests/test_project_scheduler.py` |

**Tiêu chí hoàn thành (DoD):**
- [ ] Manual mode: sửa ngày phase → không cascade
- [ ] Auto mode: sửa ngày → preview → apply → successors dời đúng FS
- [ ] Cancel preview → không thay đổi DB
- [ ] Critical path highlight đúng trên WBS + Gantt
- [ ] Resource heatmap hiển thị overload (>100% đỏ)
- [ ] UAT-7 đến UAT-12 pass

**Milestone:** **Phase 2 Production Release** (DB 0067+0068 + Backend + Frontend Sprint 4).

---

## PHỤ LỤC A — Ma trận phụ thuộc Sprint

```
Sprint 1 (BE rollup)
    └── Sprint 2 (FE SSOT) ──► Phase 1 Release
            └── Sprint 3 (Baseline + FS)
                    └── Sprint 4 (Auto Schedule + CPM + Resource) ──► Phase 2 Release
```

Sprint 3 **không thể** bắt đầu trước khi Sprint 2 hoàn thành (FE phải đọc `wbs-tree` trước khi thêm dependency UI).

Sprint 4 **phụ thuộc** Sprint 3 (cần dependency FS cho scheduler).

---

## PHỤ LỤC B — Checklist trước khi bắt đầu code

- [ ] Review và phê duyệt tài liệu này
- [ ] Xác nhận ngưỡng `schedule_status`: ahead/on_track/behind (±5%)
- [ ] Xác nhận `capacity_hours_per_week` mặc định = 40
- [ ] Xác nhận default `planned_effort` khi NULL: 8h/ngày × duration
- [ ] Staging environment sẵn sàng
- [ ] Backup policy cho migration 0066
- [ ] Lịch UAT với PM thực tế

---

## PHỤ LỤC C — Out of Scope (Phase 3 — tương lai)

| Hạng mục | Ghi chú |
|----------|---------|
| Dependency SS/FF/SF | Sau khi FS + Auto Schedule ổn định 2–3 tháng |
| Earned Value Management (PV/EV/AC/CPI) | Cần module cost |
| Export Excel .xlsx | Backlog hiện có |
| Multi-project portfolio Gantt | |
| Xóa legacy components | `ProjectGantt.jsx`, `ProjectCalendar.jsx` |

---

*Tài liệu này chỉ là kế hoạch triển khai. Không có code hay migration nào được tạo cho đến khi được phê duyệt.*
