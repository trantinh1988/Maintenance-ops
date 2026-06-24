# Báo cáo triển khai — Trang Quản lý dự án (Công trình dự án)

**Ngày lập báo cáo:** 23/06/2026  
**Module:** Công trình dự án (`/projects`)  
**Mục tiêu:** Cải thiện trải nghiệm sử dụng, giao diện trực quan hơn, và cho phép xuất báo cáo tiến độ dự án theo mẫu Gantt Schedule (Excel) tại bất kỳ thời điểm nào.

---

## 1. Tóm tắt

Trang **Quản lý dự án** (menu: *Công Trình Dự Án*) đã được cải tiến với các hạng mục chính:

| Hạng mục | Trạng thái |
|----------|------------|
| Redesign trang danh sách dự án (Card Grid) | ✅ Hoàn thành |
| API báo cáo đầy đủ theo từng dự án | ✅ Hoàn thành |
| Xuất báo cáo Gantt (PDF qua trình duyệt) | ✅ Hoàn thành |
| Nút xuất báo cáo trên trang chi tiết | ✅ Hoàn thành |
| Giảm số tab trang chi tiết (8 → 5) | ⏳ Chưa triển khai |
| Xuất file Excel `.xlsx` thật | ⏳ Chưa triển khai |

---

## 2. Bối cảnh & vấn đề ban đầu

Trước khi cải tiến, module hoạt động ổn định nhưng gặp các hạn chế về UX:

- **Trang danh sách** chỉ hiển thị dạng bảng (Table), khó nắm bắt tiến độ và deadline nhanh.
- **Bộ lọc** nằm trong panel ẩn/hiện, phải thêm thao tác mới lọc được.
- **Tab "Báo cáo"** trên trang danh sách chỉ có báo cáo tuần/tháng toàn hệ thống (CSV), không liên kết trực tiếp với từng dự án.
- **Không có báo cáo theo dự án** — người dùng không thể chọn một dự án và xuất toàn bộ tiến độ tại thời điểm hiện tại.
- **Trang chi tiết** có 8 tab (Tổng quan, Giai đoạn, Công việc, Nhân sự, Kanban, Lịch, Gantt, Tài liệu) — nhiều tab gây quá tải.

---

## 3. Các thay đổi đã thực hiện

### 3.1. Backend — API báo cáo dự án

**File:** `backend/app/views.py`  
**Endpoint mới:** `GET /api/projects/{id}/full-report/`

Action `full_report` được thêm vào `ProjectViewSet`, trả về JSON đầy đủ phục vụ sinh báo cáo phía client.

**Cấu trúc response:**

```json
{
  "project": { "code", "name", "status", "start_date", "planned_end_date", "manager_name", ... },
  "kpi": { "tasks_total", "tasks_completed", "tasks_in_progress", "tasks_overdue", "completion_rate", ... },
  "phases": [ { "name", "items": [...], "progress_percent", ... } ],
  "tasks_grouped": [ { "status", "label", "tasks": [...] } ],
  "tasks_flat": [ { "name", "start_date", "due_date", "completed_date", "assignees", "phase_name", ... } ],
  "assignments": [ { "user_name", "role_label", "task_count", ... } ],
  "generated_at": "YYYY-MM-DD"
}
```

**Điểm nổi bật:**

- Lấy **toàn bộ công việc** (kể cả subtask), sắp xếp theo `start_date`, `due_date`, `name`.
- Trả thêm `tasks_flat` — danh sách phẳng, tiện cho biểu đồ Gantt.
- Tính KPI: tổng task, hoàn thành, đang làm, trễ hạn, tỷ lệ hoàn thành, giai đoạn.
- Không thay đổi database — không cần migration.

---

### 3.2. Frontend — Trang danh sách dự án (`Projects.jsx`)

**File:** `frontend/src/pages/Projects.jsx`

#### Giao diện Card Grid (mặc định)

- Lưới **3 cột** (desktop) / 2 cột (tablet) / 1 cột (mobile).
- Mỗi card hiển thị:
  - Mã dự án + tag trạng thái (màu)
  - Tên dự án (click vào chi tiết)
  - Progress bar % tiến độ
  - Quản lý dự án
  - Ngày kết thúc dự kiến + số ngày còn lại (đỏ nếu sắp/trễ hạn)
- **Actions trên card:** Chi tiết · Báo cáo · Sửa · Xóa

#### Toggle Card / Table

- Nút **"Dạng bảng" / "Dạng thẻ"** cho phép chuyển về Table view nếu người dùng quen dùng bảng.
- Table view cũng có nút xuất báo cáo trên từng dòng.

#### Filter inline

- Ô tìm kiếm (mã, tên) và dropdown trạng thái hiển thị **trực tiếp** trên trang, không cần mở panel riêng.

#### KPI tóm tắt

- Giữ dải thống kê: Tổng dự án · Đang thực hiện · Tỷ lệ HT task · Task trễ hạn · Tiến độ TB · Tổng task.

#### Đã loại bỏ / đơn giản hóa

- Tab **"Báo cáo"** (báo cáo tuần/tháng toàn hệ thống) trên trang danh sách.
- Bảng **khối lượng công việc theo nhân sự** (workload) trên trang danh sách.
- Panel filter ẩn/hiện (collapse).

> Component `ProjectReportsPanel.jsx` vẫn tồn tại trong codebase nhưng không còn được gắn vào trang danh sách.

---

### 3.3. Frontend — Xuất báo cáo Gantt (`ProjectReportExport.jsx`)

**File:** `frontend/src/pages/projects/ProjectReportExport.jsx` *(file mới)*

Hàm export: `exportProjectReport(projectId)`

#### Luồng hoạt động

1. Gọi `GET /projects/{id}/full-report/`
2. Dựng HTML theo mẫu **Gantt Schedule Excel**
3. Mở cửa sổ mới → gọi `window.print()` → người dùng lưu PDF hoặc in

#### Định dạng báo cáo (theo mẫu người dùng cung cấp)

| Thành phần | Mô tả |
|------------|-------|
| Tiêu đề | *Quản lý danh sách kế hoạch công việc, chi tiết công việc thành phần* |
| Meta | Ngày bắt đầu · Ngày báo cáo (hôm nay) · Mã dự án · QL dự án |
| Cột trái | Dự án · Đơn vị · Phụ trách · Danh sách công việc · Start · Finish · End |
| Timeline phải | Cột theo ngày — hàng trên: `07, 08, 09...` · hàng dưới: `CN, 2, 3, 4...` |
| Màu Gantt | Xanh đậm `#2F5496` = đã thực hiện · Xanh nhạt `#BDD7EE` = kế hoạch còn lại · Đỏ `#C00000` = quá hạn · Vàng = cột ngày báo cáo |
| In | Khổ **A4 ngang** (landscape) |
| Logo | Dùng `reportLogo.js` (cùng pattern các module khác) |

#### Ánh xạ dữ liệu

| Cột báo cáo | Nguồn dữ liệu |
|-------------|---------------|
| Dự án | `project.name` |
| Đơn vị | Tên giai đoạn (`phase_name`) hoặc tổ chức |
| Phụ trách | Chữ cái đầu tên người được giao task |
| Danh sách công việc | Tên task (+ hạng mục nếu có) |
| Start | `task.start_date` |
| Finish | `task.due_date` |
| End | `task.completed_date` |

#### Yêu cầu dữ liệu để Gantt hiển thị đúng

Mỗi công việc nên có **ngày bắt đầu** và **hạn hoàn thành**. Nếu thiếu, dòng vẫn xuất hiện trong bảng nhưng không có thanh Gantt.

---

### 3.4. Frontend — Trang chi tiết dự án (`ProjectDetail.jsx`)

**File:** `frontend/src/pages/ProjectDetail.jsx`

- Thêm nút **"Xuất báo cáo"** (`FilePdfOutlined`) nổi bật ở header, cạnh nút Tải lại.
- Một click → gọi `exportProjectReport(project.id)` → mở báo cáo Gantt.

**Chưa thay đổi:** Trang chi tiết vẫn giữ **8 tab** (Tổng quan, Giai đoạn & Hạng mục, Công việc, Nhân sự, Kanban, Lịch, Gantt, Tài liệu).

---

## 4. Danh sách file thay đổi

| File | Loại thay đổi |
|------|---------------|
| `backend/app/views.py` | Thêm action `full_report` |
| `frontend/src/pages/Projects.jsx` | Redesign Card Grid, filter inline, nút báo cáo |
| `frontend/src/pages/projects/ProjectReportExport.jsx` | **File mới** — logic xuất báo cáo Gantt |
| `frontend/src/pages/ProjectDetail.jsx` | Thêm nút xuất báo cáo |

**File không thay đổi nhưng liên quan:**

| File | Vai trò |
|------|---------|
| `frontend/src/utils/reportLogo.js` | Logo & CSS header cho báo cáo in |
| `frontend/src/pages/projects/ProjectReportsPanel.jsx` | Báo cáo tuần/tháng (không còn trên UI danh sách) |
| `frontend/src/pages/projects/ProjectGantt.jsx` | Gantt trong trang chi tiết (UI, không dùng cho export) |
| `frontend/src/App.jsx` | Route `/projects`, `/projects/:id` (không đổi) |

---

## 5. Hướng dẫn sử dụng

### Xuất báo cáo từ trang danh sách

1. Vào menu **Công Trình Dự Án** (`/projects`)
2. Trên card dự án → click **Báo cáo**
3. Cửa sổ in mở ra → chọn **Lưu dưới dạng PDF** hoặc In

### Xuất báo cáo từ trang chi tiết

1. Mở dự án → `/projects/{id}`
2. Click nút **Xuất báo cáo** ở góc phải header
3. Lưu PDF hoặc in

### Chuyển đổi giao diện danh sách

- Click **"Dạng bảng"** để xem Table view
- Click **"Dạng thẻ"** để quay lại Card Grid

---

## 6. API liên quan (tham khảo)

| Method | Endpoint | Mô tả |
|--------|----------|-------|
| GET | `/api/projects/` | Danh sách dự án (phân trang, lọc) |
| GET | `/api/projects/kpi-summary/` | KPI tổng hợp module |
| GET | `/api/projects/{id}/full-report/` | **Mới** — Dữ liệu báo cáo đầy đủ |
| GET | `/api/projects/{id}/dashboard/` | Dashboard trang chi tiết |
| GET | `/api/projects/reports/weekly/` | Báo cáo tuần (vẫn tồn tại API) |
| GET | `/api/projects/reports/monthly/` | Báo cáo tháng (vẫn tồn tại API) |

---

## 7. Triển khai / vận hành

- **Backend:** Restart service Django/Gunicorn để nhận endpoint `full-report`.
- **Frontend:** Vite dev server hot-reload tự động; production cần build lại image/container.
- **Database:** Không cần migration.

---

## 8. Hạng mục chưa triển khai (đề xuất tiếp theo)

| Hạng mục | Mô tả |
|----------|-------|
| Giảm tab trang chi tiết | Gộp Giai đoạn + Công việc + Kanban; đưa Gantt mini vào Tổng quan |
| Xuất Excel `.xlsx` | File Excel thật có biểu đồ Gantt (cần thư viện như `xlsx` hoặc export server-side) |
| Khôi phục báo cáo tuần/tháng | Đưa `ProjectReportsPanel` vào menu riêng hoặc tab phụ nếu vẫn cần |
| Chọn ngày báo cáo | Cho phép chọn "Ngày báo cáo" tùy ý thay vì mặc định hôm nay |
| Báo cáo nhiều dự án | Xuất Gantt gộp nhiều dự án trên một file |

---

## 9. Kiến trúc tổng quan (sau cải tiến)

```
┌─────────────────────────────────────────────────────────────┐
│  Projects.jsx (Danh sách)                                   │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐                       │
│  │ Card 1  │ │ Card 2  │ │ Card 3  │  ← Card Grid / Table  │
│  │ [Báo cáo]│ │ [Báo cáo]│ │ [Báo cáo]│                       │
│  └────┬────┘ └────┬────┘ └────┬────┘                       │
└───────┼───────────┼───────────┼─────────────────────────────┘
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
        HTML Gantt Schedule → window.print() → PDF
```

---

## 10. Kết luận

Module **Quản lý dự án** đã được cải tiến theo hướng **trực quan hơn** (Card Grid, filter inline) và **xuất báo cáo nhanh** (1 click → báo cáo Gantt theo mẫu Excel). Thay đổi tập trung vào frontend UX và một API backend mới, không ảnh hưởng cấu trúc database hiện có.

Người dùng có thể xuất báo cáo tiến độ **bất kỳ lúc nào** cho **từng dự án cụ thể**, đáp ứng yêu cầu nghiệp vụ ban đầu.
