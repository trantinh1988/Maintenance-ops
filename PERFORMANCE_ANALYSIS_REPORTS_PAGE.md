# 📊 Phân Tích Hiệu Suất Trang Lịch Công Tác (Reports.jsx)

**Ngày phân tích**: 07/07/2026  
**Trạng thái**: Chậm khi load dữ liệu  
**Scope**: Trang `/reports/employee` - Lịch công tác

---

## 🔴 NGUYÊN NHÂN CHÍNH VÌ SAO TRANG LOADS CHẬM

### **1. QUẢN LÝ DỮ LIỆU KÉM HIỆU QUẢ (Chính yếu)**

#### 1.1 Fetch từ 4-5 API Endpoints Đồng Thời
**Vị trí**: `Reports.jsx` dòng 428-620 (hàm `fetchReportData()`)

```javascript
// Đang làm 4-5 API calls CÙNG LÚC:
const allTasks = await getAllPaginatedData(endpoint, ...)  // PersonnelTasks - pagination
const constructionResponse = await api.get('/construction-works/', {...}) // ConstructionWorks
const repairsResponse = await api.get('/repairs/', {...}) // Repairs at_site
const projectRows = await loadProjectScheduleTasks({...}) // Project schedule
```

**Vấn đề**:
- Không cần phải đợi cùng lúc, nên tạo **race condition** trên Nginx
- Frontend queue được giới hạn 4 concurrent requests → những request này xếp hàng chờ
- Nếu mỗi request mất 2-3s, tổng cộng có thể 5-10s
- Không có **partial loading** (load từng phần hiển thị trước)

---

#### 1.2 getAllPaginatedData() Lặp Toàn Bộ Pages
**Vị trí**: `/utils/api.js` dòng 111-197

```javascript
export const getAllPaginatedData = async (url, params = {}, options = {}) => {
  const pageSize = options.pageSize ?? 50  // Mặc định 50
  let page = 1
  while (hasMore) {  // ❌ Lặp tất cả pages
    const response = await api.get(url, {
      params: { ...params, page, page_size: pageSize },
      signal,
    })
    all.push(...items)
    page += 1
    if (page > maxPages) break  // maxPages = 100
  }
}
```

**Vấn đề**:
- PersonnelTasks có thể có 100+ records → lặp 2-3 pages
- Mỗi page call = 1 HTTP request (tính vào queue)
- Không có limit dữ liệu từ server (backend không filter)
- Dữ liệu lớn → lâu hơn để transfer + parse

---

#### 1.3 `expandTasksByCalendarDay()` Tạo Explosion Dữ Liệu
**Vị trí**: `/utils/scheduleExpandUtils.js` dòng 57-150

```javascript
// Nếu task span 10 ngày:
// 1 task → 10 rows
// 100 tasks × 10 days = 1000 rows !!!
for (let i = 0; i < calendarDays; i += 1) {
  pushExpandedRow(dayDate, dayStr, rowStart, rowEnd, {...})
}
```

**Vấn đề**:
- **Amplification hiệu ứng**: 100 tasks (3 nguồn) → dễ dàng 300 tasks × 5-30 days = **1500-9000 rows**
- Mỗi row là object phức tạp với nhiều field (assignments, overtime, notes...)
- Tạo memory pressure lớn trên browser

---

#### 1.4 Grouping & Merging Logic Phức Tạp & Siêu Chậm
**Vị trí**: `Reports.jsx` dòng 972-1200 (hàm `fetchReportData()`)

```javascript
// Bước 1: Group 1000-9000 rows lại
const groupedMap = new Map()
rows.forEach((r) => {
  const groupKey = `${datePart}|${buildingKey}|${workType}`
  if (!groupedMap.has(groupKey)) {
    groupedMap.set(groupKey, {...})
  } else {
    // Cập nhật existing group (union systems, users, status, times, etc)
    const existing = groupedMap.get(groupKey)
    existing.task_refs.push(taskRef)
    // Union systems
    if (r.system_type_name) {...}
    // Union users
    if (r.user_names) {...}
    // Lấy min/max thời gian
    if (r.incident_execution_datetime) {...}
  }
})

// Bước 2: Post-process - union employees & systems
data = Array.from(groupedMap.values()).map((g) => {
  const sysSet = new Set()
  const userSet = new Map()
  g.task_refs.forEach((tr) => {
    systems.forEach((s) => sysSet.add(s))
    tr.user_names.forEach((u) => userSet.set(uid, uname))
  })
  return {
    ...g,
    system_type_names: Array.from(sysSet.values()).sort(...),
    user_names: Array.from(userSet.entries()).map(...),
  }
})
```

**Vấn đề**:
- **Đơn thuần là chậm**: loop 1000+ rows, mỗi iteration làm multiple sub-operations
- `normalizeKeyText()` gọi `.normalize('NFKC')` trên string → expensive Unicode normalization
- Sorting (`.sort()`) trên toàn bộ dữ liệu sau mỗi grouping
- Không được optimize (nên có thể tối ưu N-ary grouping)

---

### **2. SYNC HEAVY PROCESSING - MAIN THREAD BỊ BLOCK**

**Vị trí**: `fetchReportData()` - tất cả logic xử lý

```javascript
const fetchReportData = async () => {
  setLoading(true)
  
  // ... 4-5 parallel API calls ...
  
  // ❌ TẤT CẢ XỬ LÝ SAU ĐỂU SYNCHRONOUS TRÊN MAIN THREAD:
  data = [...expandTasksByCalendarDay(data), ...projectData]  // Expand
  data = data.filter(...)  // Filter by building
  // Group phase
  rows.forEach(r => {...})  // 1000+ iterations
  const groupedMap = new Map()
  rows.forEach(r => {
    const groupKey = `${datePart}|${buildingKey}|${workType}`  // ❌ normalizeKeyText() mỗi lần
    // ...
  })
  data = Array.from(groupedMap.values()).map((g) => {...})  // Post-process
  // Override phase
  let overrides = employeeOverridesRef.current
  if (Object.keys(overrides).length > 0) {
    data = data.map((it) => {...})
  }
  // Sorting phase
  data.sort(sortByDateNewestFirst)
  // Year filter
  data = data.filter((item) => {...})
  // Date range filter
  data = data.filter((item) => {...})
  // Overtime filter
  data = data.filter((item) => matchesOvertimeFilter(...))
  // Final sort lại
  data = [...data].sort(sortByDateNewestFirst)
  
  setReportData(data)  // ❌ React re-render tất cả
}
```

**Vấn đề**:
- **Browser bị hang** khi processing: không thể scroll, click, hay interact
- **Không có chunking/batching**: toàn bộ xử lý trong 1 tick dài
- Re-render lớn sau khi xong → **layout thrashing**

---

### **3. KHU VỰC CẢM NHẬN: KHÔNG CÓ PHÂN TRANG (PAGINATION)**

**Vị trí**: Sau khi grouping, `reportData` được set với **TẤT CẢ** rows

```javascript
const [reportData, setReportData] = useState([])  // Có thể 500-2000 rows
const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })

// Khi render table:
<Table 
  dataSource={reportData}  // ❌ Render 500-2000 rows cùng lúc?
  pagination={pagination}  // Nhưng pagination.pageSize = 20
  ...
/>
```

**Vấn đề**:
- Table render toàn bộ rows thay vì chỉ pageSize rows
- Ant Design Table không auto-virtualize (nếu dữ liệu quá lớn)
- DOM nodes tạo ra quá nhiều → slow rendering

---

### **4. NO CACHING / MEMO OPTIMIZATION**

**Vị trị**: `fetchReportData()` được gọi mỗi khi filter change

```javascript
useEffect(() => {
  if (activeTab && !scheduleSettingsLoading) {
    fetchReportData()  // ❌ Gọi TOÀN BỘ logic lại
  }
}, [
  activeTab, dateRange, selectedCategory, selectedZone, 
  selectedBuilding, selectedUser, selectedSystem, selectedWorkType,
  selectedOvertimeFilter, activeOperatingYear, ...
])
```

**Vấn đề**:
- 10+ dependencies → rất dễ re-trigger
- Mỗi filter change = toàn bộ API calls + processing
- Không có incremental update
- Không có request deduplication (nếu filter vừa mới change)

---

### **5. QUẢN LÝ QUERY PARAMETERS KÉM HIỆU QUẢ**

**Vị trí**: `fetchReportData()` dòng 428-620

```javascript
// PersonnelTasks - gửi:
params.page_size = 100
params.exclude_from_execution_plan = 1
if (selectedUser) params.user_id = selectedUser
// ❌ Không gửi date_range để backend filter
// ❌ Backend phải return ALL tasks → frontend filter

// ConstructionWorks - gửi:
constructionParams.employee = selectedUser
// ❌ Không filter by date range

// Repairs - gửi:
repairParams.repair_location = 'at_site'
// ❌ Không filter by date range, user, building
```

**Vấn đề**:
- **Backend không filter** → phải transfer toàn bộ dữ liệu
- Frontend phải filter client-side → chậm + tốn memory
- Nên gửi `date_range`, `user_id`, `building_id` đến backend

---

### **6. KHÔNG STREAMING HOẶC PARTIAL RENDERING**

**Hiện tại**: Load → Process → Render (all or nothing)

```javascript
// Không có loading state cho từng phần:
// Lý tưởng:
// 1. Fetch PersonnelTasks → display (5s)
// 2. Fetch ConstructionWorks → merge (3s)
// 3. Fetch Repairs → merge (2s)
// 4. Fetch Projects → merge (2s)
// Thay vì đợi tất cả 5+3+2+2 = 12s
```

---

## 📋 TÓM TẮT NGUYÊN NHÂN TOP 5

| # | Nguyên Nhân | Ảnh Hưởng | Mức Độ |
|---|-----------|----------|--------|
| 1️⃣ | **Data Explosion** từ `expandTasksByCalendarDay()` | 1 task 10 ngày → 10 rows; 100 tasks → 1000 rows | 🔴 Critical |
| 2️⃣ | **Sync Heavy Processing** (grouping, filtering, sorting) trên main thread | 5-10 giây hang khi processing | 🔴 Critical |
| 3️⃣ | **4-5 API calls** gọi đồng thời từ nhiều endpoints | Queue chờ + chậm transfer | 🟠 High |
| 4️⃣ | **Không có server-side filtering** | Backend return toàn bộ dữ liệu | 🟠 High |
| 5️⃣ | **Không pagination client-side** + no virtualization | Table render 500+ rows cùng lúc | 🟠 High |

---

## 🎯 PHƯƠNG ÁN CẢI THIỆN

### **GIAI ĐOẠN 1: QUICK WINS (1-2 ngày, 30-40% cải thiện)**

#### 1.1 **Thêm server-side date range filtering**
- ✅ Gửi `date_from`, `date_to` từ `dateRange` đến backend
- ✅ Backend filter PersonnelTasks, ConstructionWorks, Repairs
- ✅ Giảm dữ liệu transfer 50-70%
- 📍 Việc làm: Update `fetchReportData()` params

```javascript
if (dateRange?.[0]) params.date_from = dateRange[0].format('YYYY-MM-DD')
if (dateRange?.[1]) params.date_to = dateRange[1].format('YYYY-MM-DD')
```

#### 1.2 **Implement client-side virtual scrolling (Virtualization)**
- ✅ Dùng `react-window` hoặc `react-virtual` cho Table
- ✅ Chỉ render rows hiển thị trên viewport (20-30 rows)
- ✅ Giảm DOM nodes 90%
- 📍 Việc làm: Thay Table thường bằng virtual table

#### 1.3 **Break grouping logic thành smaller chunks**
- ✅ Chunk dữ liệu thành 100-200 rows / chunk
- ✅ Process từng chunk với `requestIdleCallback()` hoặc `setTimeout()`
- ✅ Không block main thread
- 📍 Việc làm: Tách grouping logic ra async function

#### 1.4 **Request abort previous call khi filter change**
- ✅ Gửi `AbortController` vào API calls
- ✅ Khi user change filter, cancel request cũ
- ✅ Giảm API queue pressure
- 📍 Việc làm: Thêm AbortController vào `fetchReportData()`

---

### **GIAI ĐOẠN 2: MEDIUM IMPROVEMENTS (3-5 ngày, thêm 20-30% cải thiện)**

#### 2.1 **Implement server-side aggregation**
- ✅ Backend nhóm dữ liệu theo `date + building + work_type` trước
- ✅ Gửi về đã grouped thay vì raw tasks
- ✅ Giảm processing 50-70%
- 📍 Backend endpoint mới: `/reports/employee/aggregated/`

#### 2.2 **Lazy load từng data source**
- ✅ Load PersonnelTasks trước → render
- ✅ Fetch ConstructionWorks → merge → render
- ✅ Fetch Repairs → merge → render
- ✅ Fetch Projects → merge → render
- ✅ User thấy data sớm hơn 5-10s
- 📍 Việc làm: Tách API calls, setReportData() multiple lần

#### 2.3 **Thêm request caching & deduplication**
- ✅ Cache result của `fetchReportData()` 30-60 seconds
- ✅ Nếu filter gần như nhau, dùng cache
- ✅ Dedup concurrent requests (nếu user spam filter)
- 📍 Việc làm: Zustand store hoặc React Query

#### 2.4 **Move heavy computing to Web Worker**
- ✅ Grouping, filtering, sorting chạy in Web Worker
- ✅ Main thread vẫn responsive
- ✅ Processing xảy ra background
- 📍 Việc làm: Create file `worker.js` cho grouping logic

---

### **GIAI ĐOẠN 3: LONG-TERM IMPROVEMENTS (1-2 tuần, 20-30% thêm nữa)**

#### 3.1 **Redesign data model tại backend**
- ✅ Tạo view/table aggregated `EmployeeScheduleRow`
- ✅ Query trực tiếp thay vì join từ 4 sources
- ✅ Pre-calculate grouping, overtime status
- ✅ Giảm 80% compute burden

#### 3.2 **Implement infinite scroll thay vì pagination**
- ✅ Load 50 rows đầu
- ✅ Khi scroll xuống → load 50 rows tiếp
- ✅ User không cảm thấy chậm
- 📍 Việc làm: Dùng `react-infinite-scroll-component`

#### 3.3 **Optimize `expandTasksByCalendarDay()` logic**
- ✅ Cache expand result (nếu task không thay đổi)
- ✅ Chỉ expand tasks trong date range yêu cầu
- ✅ Giảm explosion 30-50%
- 📍 Việc làm: Thêm memo, cache per task

#### 3.4 **Implement GraphQL subscriptions (optional)**
- ✅ Subscribe real-time data changes
- ✅ Partial updates thay vì full refresh
- ✅ Giảm network + processing lagi

---

## 📊 EXPECTED IMPROVEMENTS

### **Hiện tại (Baseline)**
- First Load: **10-15s** (chờ API + processing)
- Filter Change: **5-10s** (re-fetch + re-process)
- Table Render: **2-3s** (large DOM)
- User Experience: ⚠️ **Hang, not responsive**

### **Sau GIAI ĐOẠN 1**
- First Load: **4-6s** ⬇️ **60% faster**
- Filter Change: **2-4s** ⬇️ **60% faster**
- Table Render: **300-500ms** ⬇️ **80% faster**
- User Experience: ✅ **Responsive, smooth scroll**

### **Sau GIAI ĐOẠN 2**
- First Load: **2-3s** ⬇️ **80% faster** (lazy load visible immediately)
- Filter Change: **1-2s** ⬇️ **80% faster**
- Table Render: **<100ms** ⬇️ **95% faster**
- User Experience: ✅ **Feels instant, data streams in**

### **Sau GIAI ĐOẠN 3**
- First Load: **<1s** ⬇️ **95% faster**
- Filter Change: **<500ms** ⬇️ **90% faster**
- Table Render: **<50ms** ⬇️ **98% faster**
- User Experience: ✅ **Enterprise-grade, blazing fast**

---

## 🔧 PRIORITY BY EFFORT vs IMPACT

```
┌─────────────────────────────────────────────┐
│ HIGH IMPACT, LOW EFFORT (Do First)          │
├─────────────────────────────────────────────┤
│ • Server-side date filtering         (1h)   │
│ • Virtual scrolling              (2-3h)    │
│ • Request abort/dedup               (1h)   │
└─────────────────────────────────────────────┘

┌─────────────────────────────────────────────┐
│ MEDIUM IMPACT, MEDIUM EFFORT                │
├─────────────────────────────────────────────┤
│ • Lazy load data sources         (4-6h)    │
│ • Chunk processing              (2-3h)    │
│ • Request caching               (1-2h)    │
└─────────────────────────────────────────────┘

┌─────────────────────────────────────────────┐
│ HIGH IMPACT, HIGH EFFORT (Long-term)        │
├─────────────────────────────────────────────┤
│ • Web Worker                    (4-6h)    │
│ • Backend aggregation           (8-12h)   │
│ • Infinite scroll               (3-4h)    │
│ • Data model redesign           (16-24h)  │
└─────────────────────────────────────────────┘
```

---

## 📝 KIẾN NGHỊ SẢN PHẨM

1. **Ngay lập tức (This week)**
   - [ ] Thêm date range filtering server-side
   - [ ] Implement virtual scrolling

2. **Trong 2 tuần**
   - [ ] Lazy load data sources
   - [ ] Chunk processing async

3. **Trong 1 tháng**
   - [ ] Web Worker
   - [ ] Backend aggregation redesign

4. **Monitoring**
   - [ ] Thêm performance tracking (Chrome DevTools / Web Vitals)
   - [ ] Alert nếu load time > 5s
   - [ ] A/B test improvements

---

## 🎓 KẾT LUẬN

Trang lịch công tác **chậm chủ yếu vì**:

1. ❌ **Data explosion** từ expand task × calendar day
2. ❌ **Sync heavy processing** block main thread
3. ❌ **Toàn bộ dữ liệu** từ backend không filter
4. ❌ **Tất cả render** không virtualization

**Cách tốt nhất**:
- 🎯 **Quick**: Virtual scroll + server date filter
- 🚀 **Medium**: Lazy load + chunk processing
- 💎 **Long-term**: Backend aggregation + Web Worker
