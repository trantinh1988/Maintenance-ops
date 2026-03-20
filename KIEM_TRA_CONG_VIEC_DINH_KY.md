# Kiểm tra "Công việc định kỳ" - Task bị ẩn

## Tóm tắt

Trang **"Công việc định kỳ"** (`/assignments/add`) có **2 filter mặc định** làm ẩn các task:

1. **Khoảng ngày** (`date_range`): mặc định **30 ngày gần nhất** (từ hôm nay về trước 30 ngày)
2. **Năm vận hành** (`operating_year`): mặc định **năm hiện tại** (lưu trong localStorage)

→ Task có **`execution_date`** nằm **ngoài 30 ngày gần đây** hoặc **năm khác năm đang chọn** sẽ **KHÔNG hiển thị**.

---

## Chi tiết các filter

### 1. **Khoảng ngày** (Date Range)

**Vị trí:** `frontend/src/pages/Assignments.jsx`, dòng 76-88

```javascript
const [filters, setFilters] = useState(() => ({
  work_type: isMaintenancePage ? 'maintenance' : isIncidentPage ? 'incident' : null,
  // ...
  date_range: [dayjs().subtract(30, 'day'), dayjs()], // ← MẶC ĐỊNH 30 NGÀY GẦN NHẤT
}))
```

**Gửi đến backend:**
- `execution_date_after` = ngày bắt đầu (30 ngày trước)
- `execution_date_before` = ngày hôm nay

**Backend filter** (`backend/app/views.py`, dòng 1768-1773):
```python
execution_date_after = self.request.query_params.get('execution_date_after')
execution_date_before = self.request.query_params.get('execution_date_before')
if execution_date_after:
    queryset = queryset.filter(execution_date__date__gte=execution_date_after)
if execution_date_before:
    queryset = queryset.filter(execution_date__date__lte=execution_date_before)
```

→ **Task có `execution_date` < 30 ngày trước hoặc > hôm nay sẽ BỊ LỌC BỎ.**

---

### 2. **Năm vận hành** (Operating Year)

**Vị trí:** `frontend/src/pages/Assignments.jsx`, dòng 101-107

```javascript
const getInitialOperatingYear = () => {
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return dayjs().year() // ← MẶC ĐỊNH NĂM HIỆN TẠI
}
const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
```

**Gửi đến backend:**
- `operating_year` = năm đang chọn (ví dụ: 2025, 2026)

**Backend filter** (`backend/app/views.py`, dòng 1774-1780):
```python
operating_year = self.request.query_params.get('operating_year')
if operating_year:
    try:
        year = int(operating_year)
        queryset = queryset.filter(execution_date__year=year)
    except (ValueError, TypeError):
        pass
```

→ **Task có `execution_date` thuộc năm KHÁC năm đang chọn sẽ BỊ LỌC BỎ.**

---

## Cách xem tất cả task (bao gồm task bị ẩn)

### A. Mở rộng khoảng ngày

1. Tại trang **"Công việc định kỳ"**, click nút **Filter** (biểu tượng phễu)
2. Tại **"Khoảng ngày"**, chọn:
   - Ngày bắt đầu: **1/1/2020** (hoặc xa hơn nếu cần)
   - Ngày kết thúc: **31/12/2030** (hoặc xa hơn nếu cần)
3. Click **Áp dụng**

→ Hiển thị task trong khoảng 2020-2030 (thay vì 30 ngày gần nhất).

### B. Đổi năm vận hành

1. Tại góc trên phải trang, chọn **Dropdown năm vận hành** (ví dụ: **2025**, **2026**)
2. Chọn năm khác (hoặc năm có task muốn xem)

→ Hiển thị task của năm đó.

### C. Xóa filter năm và khoảng ngày (code)

Nếu muốn **bỏ filter mặc định** để hiển thị tất cả task:

**Sửa `frontend/src/pages/Assignments.jsx`:**

```javascript
// Dòng 76: Bỏ date_range hoặc để null
const [filters, setFilters] = useState(() => ({
  work_type: isMaintenancePage ? 'maintenance' : isIncidentPage ? 'incident' : null,
  // ...
  date_range: null, // ← BỎ FILTER NGÀY
}))

// Dòng 189: Không gửi operating_year
const params = {
  work_type: filters.work_type,
  building: filters.building,
  status: filters.status,
  system_type: filters.system_type,
  leader: filters.leader,
  page_size: 500,
}
// if (activeOperatingYear) params.operating_year = activeOperatingYear // ← BỎ DÒNG NÀY

// Dòng 192: Chỉ gửi date_range nếu user chọn
if (filters.date_range && filters.date_range.length === 2) {
  params.execution_date_after = filters.date_range[0].format('YYYY-MM-DD')
  params.execution_date_before = filters.date_range[1].format('YYYY-MM-DD')
}
```

→ API sẽ **KHÔNG lọc theo năm và ngày**, trả về **tất cả task**.

---

## Filter khác có thể ẩn task

- **Trạng thái** (`status`): nếu chọn "Đang thực hiện", các task "Hoàn thành" sẽ bị ẩn.
- **Khu vực / Công trình / Hệ thống**: nếu filter theo công trình A, các task của công trình B sẽ bị ẩn.
- **Đợt** (`dot`): nếu filter theo "Đợt 2", các đợt khác (1, 3, 4...) sẽ bị ẩn.
- **Leader / Nhân viên**: nếu filter theo user A, các task của user B sẽ bị ẩn.

Để xem **tất cả**: bỏ chọn tất cả filter (chọn "Tất cả" hoặc để trống).

---

## Tóm tắt

| Filter | Giá trị mặc định | Task bị ẩn |
|--------|------------------|------------|
| **Khoảng ngày** | 30 ngày gần nhất | Task execution_date < 30 ngày trước hoặc > hôm nay |
| **Năm vận hành** | Năm hiện tại (2025, 2026...) | Task execution_date không thuộc năm đang chọn |
| **Trạng thái** | Tất cả | (Nếu chọn "Đang thực hiện" → ẩn "Hoàn thành", v.v.) |

**Để xem tất cả task:** mở rộng khoảng ngày và/hoặc bỏ filter năm vận hành.
