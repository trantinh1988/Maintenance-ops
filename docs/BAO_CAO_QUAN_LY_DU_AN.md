# Báo cáo triển khai — Module Quản lý dự án (Công trình dự án)

**Ngày lập báo cáo:** 25/06/2026  
**Module:** Công trình dự án (`/projects`)  
**Hệ thống:** Maintenance Ops Platform — Công Ty TNHH TV TM DV Gia Bảo

---

## 1. Tóm tắt điều hành

Module **Quản lý dự án** đã được cải tiến toàn diện theo hai hướng chính:

1. **Trải nghiệm người dùng** — Trang danh sách chuyển sang Card Grid trực quan; trang chi tiết gom từ 8 tab xuống 4 tab với **Workspace** thống nhất (WBS + Gantt đồng bộ).
2. **Báo cáo tiến độ** — Một click xuất báo cáo Gantt Schedule (PDF qua trình duyệt) cho từng dự án, dựa trên cấu trúc WBS đầy đủ.

| Hạng mục | Trạng thái |
|----------|------------|
| Redesign trang danh sách (Card Grid + Table toggle) | ✅ Hoàn thành |
| Filter inline (tìm kiếm + trạng thái) | ✅ Hoàn thành |
| KPI tóm tắt module trên trang danh sách | ✅ Hoàn thành |
| API báo cáo đầy đủ theo từng dự án | ✅ Hoàn thành |
| Xuất báo cáo Gantt WBS (PDF qua trình duyệt) | ✅ Hoàn thành |
| Nút xuất báo cáo (danh sách + chi tiết) | ✅ Hoàn thành |
| Workspace thống nhất — WBS + Gantt đồng bộ | ✅ Hoàn thành |
| Giảm tab trang chi tiết (8 → 4) | ✅ Hoàn thành |
| Xuất file Excel `.xlsx` thật | ⏳ Chưa triển khai |
| Chọn ngày báo cáo tùy ý | ⏳ Chưa triển khai |
| Báo cáo gộp nhiều dự án | ⏳ Chưa triển khai |

---

## 2. Bối cảnh & vấn đề ban đầu

Trước khi cải tiến, module hoạt động ổn định nhưng gặp các hạn chế:

| Vấn đề | Mô tả |
|--------|-------|
| Danh sách dự án | Chỉ hiển thị dạng bảng, khó nắm bắt tiến độ và deadline nhanh |
| Bộ lọc | Nằm trong panel ẩn/hiện, tốn thêm thao tác |
| Báo cáo theo dự án | Không có — chỉ có báo cáo tuần/tháng toàn hệ thống (CSV) |
| Trang chi tiết | 8 tab riêng lẻ (Tổng quan, Giai đoạn, Công việc, Nhân sự, Kanban, Lịch, Gantt, Tài liệu) gây quá tải |
| WBS & Gantt | Tách biệt, không đồng bộ cuộn và không chỉnh sửa inline |

---

## 3. Giải pháp đã triển khai

### 3.1. Backend — API báo cáo dự án

**File:** `backend/app/views.py`  
**Endpoint:** `GET /api/projects/{id}/full-report/`  
**Action:** `full_report` trong `ProjectViewSet`

API trả về JSON đầy đủ để frontend sinh báo cáo Gantt. **Không thay đổi database — không cần migration.**

**Cấu trúc response:**

```json
{
  "project": {
    "code", "name", "status", "start_date", "planned_end_date",
    "manager_name", "building_name", "org_name", "overall_progress", ...
  },
  "kpi": {
    "tasks_total", "tasks_completed", "tasks_in_progress", "tasks_overdue",
    "completion_rate", "phases_total", "phases_completed"
  },
  "phases": [
    {
      "name", "status", "progress_percent", "start_date", "planned_end_date",
      "items": [{ "name", "status", "progress_percent", ... }]
    }
  ],
  "tasks_grouped": [{ "status", "label", "tasks": [...] }],
  "tasks_flat": [
    {
      "name", "phase_name", "item_name", "start_date", "due_date",
      "completed_date", "assignees", "progress_percent", "parent_task_id", ...
    }
  ],
  "assignments": [{ "user_name", "role_label", "task_count", ... }],
  "generated_at": "YYYY-MM-DD"
}
```

**Điểm nổi bật:**

- Lấy toàn bộ công việc (kể cả subtask), sắp xếp theo `start_date`, `due_date`, `name`.
- `tasks_flat` phục vụ dựng cây WBS phía client.
- Tính KPI: tổng task, hoàn thành, đang làm, trễ hạn, tỷ lệ hoàn thành, giai đoạn.
- Tự phát hiện task quá hạn (`due_date < hôm nay` và chưa hoàn thành).

---

### 3.2. Frontend — Trang danh sách dự án

**File:** `frontend/src/pages/Projects.jsx`

#### Card Grid (mặc định)

- Lưới responsive: **3 cột** (desktop) · **2 cột** (tablet) · **1 cột** (mobile).
- Mỗi card hiển thị:
  - Mã dự án + tag trạng thái (màu theo `PROJECT_STATUS_OPTIONS`)
  - Tên dự án (click vào chi tiết)
  - Progress bar % tiến độ (màu theo ngưỡng)
  - Quản lý dự án
  - Ngày kết thúc dự kiến + số ngày còn lại (đỏ/cam nếu sắp hoặc trễ hạn)
- **Actions:** Chi tiết · Báo cáo · Sửa · Xóa

#### Toggle Card / Table

- Nút **"Dạng bảng" / "Dạng thẻ"** chuyển đổi giữa Card Grid và Table view.
- Table view có cột thao tác với nút xuất báo cáo trên từng dòng.

#### Filter inline

- Ô tìm kiếm (mã, tên) và dropdown trạng thái hiển thị trực tiếp trên trang.

#### KPI tóm tắt

Dải thống kê: Tổng dự án · Đang thực hiện · Tỷ lệ HT task · Task trễ hạn · Tiến độ TB · Tổng task.

#### Đã loại bỏ / đơn giản hóa

- Tab **"Báo cáo"** (báo cáo tuần/tháng toàn hệ thống) trên trang danh sách.
- Bảng **khối lượng công việc theo nhân sự** (workload).
- Panel filter ẩn/hiện (collapse).

> `ProjectReportsPanel.jsx` vẫn tồn tại trong codebase nhưng không còn gắn vào UI danh sách. API báo cáo tuần/tháng vẫn hoạt động.

---

### 3.3. Frontend — Workspace thống nhất (trang chi tiết)

**Files chính:**

| File | Vai trò |
|------|---------|
| `frontend/src/pages/ProjectDetail.jsx` | Trang chi tiết — 4 tab |
| `frontend/src/pages/projects/workspace/ProjectWorkspace.jsx` | Layout Workspace chính |
| `frontend/src/pages/projects/workspace/buildWbsTree.js` | Dựng cây WBS (Project → Phase → Item → Task → Subtask) |
| `frontend/src/pages/projects/workspace/WbsTreeTable.jsx` | Bảng WBS bên trái |
| `frontend/src/pages/projects/workspace/GanttPanel.jsx` | Biểu đồ Gantt bên phải |
| `frontend/src/pages/projects/workspace/SplitPane.jsx` | Chia màn hình trái/phải |
| `frontend/src/pages/projects/workspace/useScrollSync.js` | Đồng bộ cuộn dọc WBS ↔ Gantt |

#### Cấu trúc tab mới (8 → 4)

| Tab | Nội dung |
|-----|----------|
| **Workspace** | WBS tree + Gantt đồng bộ, chỉnh sửa inline (ngày, tiến độ, trạng thái, phụ trách) |
| **Tổng quan** | KPI compact, thông tin dự án, giai đoạn |
| **Nhân sự** | Phân công thành viên dự án |
| **Tài liệu** | Quản lý tài liệu task/dự án |

Các tab cũ **Giai đoạn**, **Công việc**, **Kanban**, **Lịch**, **Gantt** đã được gom vào **Workspace**. Component legacy (`ProjectGantt.jsx`, `ProjectCalendar.jsx`) vẫn tồn tại nhưng không còn được sử dụng trên UI.

#### Tính năng Workspace

- Cây WBS phân cấp: Dự án → Giai đoạn → Hạng mục → Công việc → Subtask.
- Split pane: bảng WBS bên trái, Gantt bên phải, cuộn đồng bộ.
- Chỉnh sửa inline theo quyền (`permissions.js`).
- Rollup tiến độ từ task lên hạng mục/giai đoạn (`rollupSync.js`).
- Expand/collapse toàn bộ cây WBS.

---

### 3.4. Frontend — Xuất báo cáo Gantt WBS

**File:** `frontend/src/pages/projects/ProjectReportExport.jsx`

**Hàm export:** `exportProjectReport(projectId)`

#### Luồng hoạt động

```
Người dùng click "Báo cáo" / "Xuất báo cáo"
        ↓
GET /api/projects/{id}/full-report/
        ↓
buildWbsTreeFromReport(data) → flattenAllRows()
        ↓
Dựng HTML Gantt Schedule (A4 ngang)
        ↓
window.open() → window.print() → Lưu PDF hoặc In
```

#### Định dạng báo cáo

| Thành phần | Mô tả |
|------------|-------|
| Tiêu đề | *Kế hoạch công việc — WBS & Gantt Schedule* |
| Meta | Dự án · Ngày bắt đầu · Ngày báo cáo (hôm nay) · QL dự án |
| Cột trái | Tên WBS · Phụ trách · Start · Finish · % |
| Timeline phải | Hàng tháng (MM/YYYY) · Hàng ngày (DD) · Hàng thứ (CN, 2, 3...) |
| Khổ in | A4 ngang (landscape) |
| Logo | `reportLogo.js` (cùng pattern các module khác) |

#### Màu Gantt

| Màu | Ý nghĩa |
|-----|---------|
| `#1A1A1A` | Giai đoạn (summary bar) |
| `#1B4F8A` | Hoàn thành |
| `#0078D4` | Đang làm / Kế hoạch |
| `#C00000` | Quá hạn |
| `#FFF2CC` (viền cam) | Cột ngày báo cáo |

#### Ánh xạ dữ liệu WBS

| Cột báo cáo | Nguồn |
|-------------|-------|
| Tên WBS | Dự án / Giai đoạn / Hạng mục / Task (có thụt lề theo cấp) |
| Phụ trách | Tên người được giao task |
| Start | `start_date` của node |
| Finish | `due_date` / `planned_end_date` |
| % | `progress_percent` |
| Thanh Gantt | Tô màu theo trạng thái và khoảng ngày |

#### Yêu cầu dữ liệu

Mỗi công việc nên có **ngày bắt đầu** và **hạn hoàn thành**. Nếu thiếu, dòng vẫn xuất hiện trong bảng nhưng không có thanh Gantt. Timeline tự căn theo tháng, giới hạn tối đa 365 ngày.

---

### 3.5. Frontend — Nút xuất báo cáo trên trang chi tiết

**File:** `frontend/src/pages/ProjectDetail.jsx`

- Nút **"Xuất báo cáo"** (`FilePdfOutlined`) ở header, cạnh nút Tải lại.
- Một click → `exportProjectReport(project.id)` → mở báo cáo Gantt.

---

## 4. Danh sách file thay đổi

### File đã sửa / thêm mới

| File | Loại thay đổi |
|------|---------------|
| `backend/app/views.py` | Thêm action `full_report` |
| `frontend/src/pages/Projects.jsx` | Redesign Card Grid, filter inline, nút báo cáo |
| `frontend/src/pages/ProjectDetail.jsx` | Gom tab, tích hợp Workspace, nút xuất báo cáo |
| `frontend/src/pages/projects/ProjectReportExport.jsx` | **Mới** — logic xuất báo cáo Gantt WBS |
| `frontend/src/pages/projects/workspace/ProjectWorkspace.jsx` | **Mới** — layout Workspace |
| `frontend/src/pages/projects/workspace/buildWbsTree.js` | **Mới** — dựng cây WBS |
| `frontend/src/pages/projects/workspace/WbsTreeTable.jsx` | **Mới** — bảng WBS |
| `frontend/src/pages/projects/workspace/GanttPanel.jsx` | **Mới** — panel Gantt |
| `frontend/src/pages/projects/workspace/GanttTimeline.jsx` | **Mới** — timeline Gantt |
| `frontend/src/pages/projects/workspace/GanttBar.jsx` | **Mới** — thanh Gantt |
| `frontend/src/pages/projects/workspace/SplitPane.jsx` | **Mới** — chia màn hình |
| `frontend/src/pages/projects/workspace/useScrollSync.js` | **Mới** — đồng bộ cuộn |
| `frontend/src/pages/projects/workspace/InlineEditCell.jsx` | **Mới** — chỉnh sửa inline |
| `frontend/src/pages/projects/workspace/taskStatusProgress.js` | **Mới** — đồng bộ trạng thái/tiến độ |
| `frontend/src/pages/projects/workspace/rollupSync.js` | **Mới** — rollup tiến độ |
| `frontend/src/pages/projects/projectWorkspace.css` | **Mới** — style Workspace |

### File liên quan (không đổi hoặc legacy)

| File | Vai trò |
|------|---------|
| `frontend/src/utils/reportLogo.js` | Logo & CSS header cho báo cáo in |
| `frontend/src/pages/projects/ProjectReportsPanel.jsx` | Báo cáo tuần/tháng (legacy, không trên UI) |
| `frontend/src/pages/projects/ProjectGantt.jsx` | Gantt cũ (legacy) |
| `frontend/src/pages/projects/ProjectCalendar.jsx` | Lịch cũ (legacy) |
| `frontend/src/pages/projects/permissions.js` | Phân quyền module dự án |
| `frontend/src/App.jsx` | Route `/projects`, `/projects/:id` |

---

## 5. Hướng dẫn sử dụng

### Xuất báo cáo từ trang danh sách

1. Vào menu **Công Trình Dự Án** (`/projects`)
2. Trên card dự án → click **Báo cáo**
3. Cửa sổ in mở ra → chọn **Lưu dưới dạng PDF** hoặc **In**

### Xuất báo cáo từ trang chi tiết

1. Mở dự án → `/projects/{id}`
2. Click nút **Xuất báo cáo** ở góc phải header
3. Lưu PDF hoặc in

### Làm việc trên Workspace

1. Mở dự án → tab **Workspace**
2. Bên trái: cây WBS — expand/collapse, chỉnh sửa inline (nếu có quyền)
3. Bên phải: Gantt đồng bộ cuộn với bảng WBS
4. Thêm giai đoạn / hạng mục / công việc qua các nút trên Workspace

### Chuyển đổi giao diện danh sách

- Click **"Dạng bảng"** để xem Table view
- Click **"Dạng thẻ"** để quay lại Card Grid

---

## 6. API liên quan

| Method | Endpoint | Mô tả |
|--------|----------|-------|
| GET | `/api/projects/` | Danh sách dự án (phân trang, lọc) |
| GET | `/api/projects/kpi-summary/` | KPI tổng hợp module |
| GET | `/api/projects/{id}/full-report/` | Dữ liệu báo cáo đầy đủ (WBS + tasks) |
| GET | `/api/projects/{id}/dashboard/` | Dashboard trang chi tiết |
| GET | `/api/projects/reports/weekly/` | Báo cáo tuần (API vẫn tồn tại) |
| GET | `/api/projects/reports/monthly/` | Báo cáo tháng (API vẫn tồn tại) |

---

## 7. Triển khai & vận hành

| Thành phần | Hành động |
|------------|-----------|
| Backend | Restart Django/Gunicorn để nhận endpoint `full-report` |
| Frontend | Vite dev server hot-reload tự động; production cần build lại image/container |
| Database | **Không cần migration** |

---

## 8. Kiến trúc tổng quan

```
┌──────────────────────────────────────────────────────────────────┐
│  Projects.jsx (Danh sách)                                        │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐                            │
│  │ Card 1  │ │ Card 2  │ │ Card 3  │  ← Card Grid / Table      │
│  │[Báo cáo]│ │[Báo cáo]│ │[Báo cáo]│                            │
│  └────┬────┘ └────┬────┘ └────┬────┘                            │
└───────┼───────────┼───────────┼──────────────────────────────────┘
        │           │           │
        └───────────┴───────────┘
                    │
                    ▼
        ProjectReportExport.jsx
                    │
                    ▼
        GET /api/projects/{id}/full-report/
                    │
                    ▼
        buildWbsTreeFromReport() → HTML Gantt → print() → PDF


┌──────────────────────────────────────────────────────────────────┐
│  ProjectDetail.jsx (Chi tiết)                                    │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Tab: Workspace                                              ││
│  │  ┌──────────────────┬──────────────────────────────────┐  ││
│  │  │ WbsTreeTable     │ GanttPanel                       │  ││
│  │  │ (WBS bên trái)   │ (Gantt bên phải, scroll sync)    │  ││
│  │  └──────────────────┴──────────────────────────────────┘  ││
│  └─────────────────────────────────────────────────────────────┘│
│  Tab: Tổng quan · Nhân sự · Tài liệu                            │
└──────────────────────────────────────────────────────────────────┘
```

---

## 9. Hạng mục chưa triển khai (đề xuất tiếp theo)

| Hạng mục | Mô tả | Ưu tiên |
|----------|-------|---------|
| Xuất Excel `.xlsx` | File Excel thật có biểu đồ Gantt (thư viện `xlsx` hoặc export server-side) | Cao |
| Chọn ngày báo cáo | Cho phép chọn "Ngày báo cáo" tùy ý thay vì mặc định hôm nay | Trung bình |
| Báo cáo nhiều dự án | Xuất Gantt gộp nhiều dự án trên một file | Trung bình |
| Khôi phục báo cáo tuần/tháng | Đưa `ProjectReportsPanel` vào menu riêng nếu vẫn cần | Thấp |
| Dọn legacy components | Xóa `ProjectGantt.jsx`, `ProjectCalendar.jsx` nếu không còn dùng | Thấp |

---

## 10. Kết luận

Module **Quản lý dự án** đã được cải tiến theo hướng **trực quan hơn** (Card Grid, Workspace WBS + Gantt đồng bộ) và **xuất báo cáo nhanh** (1 click → báo cáo Gantt WBS theo mẫu Excel). Thay đổi tập trung vào frontend UX và một API backend mới, không ảnh hưởng cấu trúc database hiện có.

Người dùng có thể:

- Quản lý tiến độ dự án trên **một màn hình Workspace** thay vì chuyển qua lại 8 tab.
- Xuất báo cáo tiến độ **bất kỳ lúc nào** cho **từng dự án cụ thể**, với cấu trúc WBS đầy đủ (giai đoạn → hạng mục → công việc → subtask).
