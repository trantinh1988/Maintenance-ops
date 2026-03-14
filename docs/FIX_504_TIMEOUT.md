# Fix 504 Gateway Timeout - Tổng hợp

## 🔧 Các lỗi đã sửa

### 1. Backend Optimizations

#### Endpoint: `/api/maintenance/plans/from_schedules/`
**Vấn đề:**
- N+1 queries: Query `PersonnelTask` trong vòng lặp cho mỗi batch row
- Load toàn bộ bảng `Building` thay vì chỉ buildings cần thiết
- Query `assignments.all()` trong loop gây N+1

**Đã sửa:**
- ✅ Prefetch `leader` và `assignments__user` khi load `active_tasks`
- ✅ Dùng `active_tasks_map` để tra cứu trong memory thay vì query DB
- ✅ Chỉ load buildings có trong schedules + parent của chúng
- ✅ Loại bỏ hoàn toàn query DB trong inner loop

**Files:** `backend/app/views.py` (lines 3397-3402, 3475-3482, 3864-3869)

---

#### Endpoint: `/api/maintenance/plans/from_assignments/`
**Vấn đề:**
- Load toàn bộ schedules thay vì chỉ schedules cần thiết
- Vòng lặp O(n²): Mỗi task loop qua tất cả schedules
- N+1 queries: Gọi `_sync_plan_item_status_from_personnel_task()` cho mỗi plan_item

**Đã sửa:**
- ✅ Chỉ load schedules cho `building_ids` có trong `maintenance_tasks`
- ✅ Dùng dict `schedule_by_building_system` để tra cứu O(1)
- ✅ Loại bỏ sync call (N+1), tính `trang_thai` trực tiếp từ `task.status`

**Files:** `backend/app/views.py` (lines 2748-2760, 2773-2783, 2814-2820, 2836-2872)

---

### 2. Frontend Optimizations

#### Maintenance.jsx
- ✅ Thêm timeout 90s cho `/from_schedules/`
- ✅ Dùng `batchesFetchingRef` để tránh gọi API trùng lặp
- ✅ Skip refetch nếu request trước chưa xong

**Files:** `frontend/src/pages/Maintenance.jsx`

---

#### AppLayout.jsx (Notifications)
- ✅ Tăng timeout từ 15s → 60s cho `/from_schedules/`
- ✅ Dùng `notificationsFetchingRef` để tránh gọi trùng lặp

**Files:** `frontend/src/components/Layout/AppLayout.jsx`

---

#### hooks.js (usePlanItems)
- ✅ Thêm timeout 60s cho `/from_assignments/`

**Files:** `frontend/src/pages/Maintenance/hooks.js`

---

### 3. Production Deployment Fixes

#### ❌ Vấn đề cũ: WebSocket Error
```
WebSocket connection to 'wss://maintenance-ops.dlez.cloud:3000/' failed
[vite] failed to connect to websocket
```

**Nguyên nhân:** Frontend Dockerfile đang chạy `npm run dev` (dev server) trong production

#### ✅ Đã sửa:
1. **Frontend Dockerfile** - Multi-stage build:
   - Stage 1: Build production (`npm run build`)
   - Stage 2: Serve static files với nginx
   - **KẾT QUẢ:** Không còn Vite dev server, không còn WebSocket error

2. **Nginx timeout** cho endpoints nặng:
   - `/api/maintenance/plans/from_schedules/`: 120s
   - `/api/maintenance/plans/from_assignments/`: 120s
   - Các API khác: 60s (default)

3. **docker-compose.yml**:
   - Frontend port: `3000` → `80`
   - Bỏ volumes mount (không cần trong production)

**Files:** 
- `frontend/Dockerfile`
- `frontend/nginx.conf` (mới)
- `nginx/default.conf`
- `docker-compose.yml`

---

## 📋 Hướng dẫn Deploy

### Bước 1: Commit các thay đổi (nếu dùng git)
```bash
git add .
git commit -m "Fix 504 timeout và production deployment"
git push
```

### Bước 2: Trên VM/Server, pull code mới
```bash
cd /path/to/Maintenance-ops
git pull
```

### Bước 3: Rebuild containers
```bash
# Stop containers cũ
docker-compose down

# Rebuild với --no-cache để đảm bảo build từ đầu
docker-compose build --no-cache

# Start lại
docker-compose up -d
```

### Bước 4: Kiểm tra logs
```bash
# Xem logs tất cả services
docker-compose logs -f

# Hoặc xem từng service
docker-compose logs -f frontend
docker-compose logs -f backend
docker-compose logs -f nginx
```

### Bước 5: Verify
1. **Không còn WebSocket error** - Check browser console
2. **API không còn 504** - Test các trang:
   - Bảo trì > Kế hoạch
   - Bảo trì > Thực hiện
   - Notifications (icon chuông)

---

## 🔍 Troubleshooting

### Nếu vẫn thấy WebSocket error:
```bash
# Xóa cache browser (Ctrl+Shift+Delete)
# Hoặc hard refresh (Ctrl+Shift+R)
```

### Nếu vẫn thấy 504:
1. Check backend logs:
   ```bash
   docker-compose logs backend | grep "from_schedules\|from_assignments"
   ```

2. Check database performance:
   ```bash
   docker-compose exec mysql mysql -uroot -proot123 -e "SHOW PROCESSLIST;"
   ```

3. Kiểm tra số lượng schedules/tasks:
   ```bash
   docker-compose exec backend python manage.py shell
   >>> from app.models import MaintenanceSchedule, PersonnelTask
   >>> MaintenanceSchedule.objects.count()
   >>> PersonnelTask.objects.filter(work_type='maintenance').count()
   ```

### Nếu container không start:
```bash
# Check lỗi build
docker-compose build frontend 2>&1 | tee build.log

# Check lỗi runtime
docker-compose logs frontend
```

---

## ⚡ Performance Expected

**Trước khi fix:**
- `/from_schedules/`: 60s+ (timeout)
- `/from_assignments/`: 60s+ (timeout)
- Queries: 1000+ queries (N+1)

**Sau khi fix:**
- `/from_schedules/`: < 10s (với 100-200 schedules)
- `/from_assignments/`: < 5s
- Queries: < 50 queries (batch load)

**Nếu vẫn chậm:** Có thể do data quá lớn, cần thêm:
- Index database
- Pagination
- Caching (Redis)

---

## 📝 Files đã thay đổi

### Backend
- `backend/app/views.py` - Optimize 2 endpoints

### Frontend
- `frontend/Dockerfile` - Production build
- `frontend/nginx.conf` - Nginx config cho frontend (mới)
- `frontend/src/pages/Maintenance.jsx` - Timeout + ref
- `frontend/src/components/Layout/AppLayout.jsx` - Timeout + ref
- `frontend/src/pages/Maintenance/hooks.js` - Timeout

### Infrastructure
- `docker-compose.yml` - Frontend port + volumes
- `nginx/default.conf` - Timeout cho endpoints nặng

---

## ✅ Checklist Deploy

- [ ] Pull code mới từ git
- [ ] `docker-compose down`
- [ ] `docker-compose build --no-cache`
- [ ] `docker-compose up -d`
- [ ] Check logs: `docker-compose logs -f`
- [ ] Test browser: Không còn WebSocket error
- [ ] Test API: Không còn 504 timeout
- [ ] Hard refresh browser (Ctrl+Shift+R)
- [ ] Test notifications (icon chuông)
- [ ] Test trang Bảo trì > Kế hoạch
- [ ] Test trang Bảo trì > Thực hiện

---

**Ngày fix:** 2026-02-12  
**Người fix:** AI Assistant (Claude)  
**Status:** ✅ READY TO DEPLOY
