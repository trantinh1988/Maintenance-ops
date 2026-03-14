# Hướng dẫn Fix lỗi 502 Bad Gateway

## Vấn đề
Khi cập nhật công việc (PATCH `/api/personnel/tasks/{id}/`) trên các trang:
- Công việc định kỳ
- Công việc đột xuất  
- Công việc thi công

Server trả về lỗi **502 Bad Gateway**.

## Nguyên nhân
1. **Nginx timeout quá ngắn**: Endpoint `/api/personnel/tasks/` mặc định chỉ có 60s timeout
2. **Backend xử lý phức tạp**: PersonnelTaskViewSet.update() thực hiện nhiều operations có thể mất thời gian

## Giải pháp đã áp dụng

### ✅ 1. Cập nhật Nginx Configuration (ĐÃ XONG)

**File đã được cập nhật: `nginx/default.conf`**

Đã thêm location block riêng cho `/api/personnel/tasks/` với timeout 90s để tránh 502:

```nginx
# Timeout dài hơn cho personnel/tasks update (PATCH/PUT)
location ~ ^/api/personnel/tasks/ {
    proxy_pass http://backend:8000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Port $server_port;
    
    # Timeout 90s cho personnel tasks update
    proxy_connect_timeout 90s;
    proxy_send_timeout 90s;
    proxy_read_timeout 90s;
}
```

### ⚠️ 2. Backend Code (CẦN KIỂM TRA)

File `backend/app/views.py` có thể có syntax errors do quá trình fix. Cần kiểm tra:

```bash
cd backend
python -m py_compile app/views.py
```

Nếu có lỗi, restore từ git hoặc container:
```bash
# Option 1: Restore từ container đang chạy
docker cp maintenance_ops_backend:/app/app/views.py backend/app/views.py

# Option 2: Nếu có git
git checkout backend/app/views.py
```

## Các bước Deploy

### Bước 1: Kiểm tra syntax backend (QUAN TRỌNG)

```bash
cd "d:\New folder\Maintenance-ops\backend"
python -m py_compile app/views.py
```

**Nếu có lỗi syntax**, restore file gốc:
```bash
docker cp maintenance_ops_backend:/app/app/views.py app/views.py
```

### Bước 2: Rebuild và restart containers

```bash
cd "d:\New folder\Maintenance-ops"

# Stop containers
docker-compose down

# Rebuild (đặc biệt nginx để áp dụng config mới)
docker-compose build nginx

# Start lại
docker-compose up -d
```

### Bước 3: Kiểm tra logs

```bash
# Check nginx logs
docker-compose logs -f nginx

# Check backend logs
docker-compose logs -f backend
```

### Bước 4: Test trên browser

1. Mở trang Công việc định kỳ / đột xuất / thi công
2. Thử cập nhật một công việc
3. Mở Browser DevTools > Network tab
4. Kiểm tra request PATCH `/api/personnel/tasks/{id}/`:
   - ✅ Không còn 502 error
   - ✅ Request hoàn thành trong < 90s
   - ✅ Status code: 200 OK (hoặc 400/500 với error message)

## Troubleshooting

### ❌ Vẫn thấy 502 sau khi restart

**Nguyên nhân có thể:**
1. Backend code có syntax error
2. Backend process bị crash
3. Request thực sự mất > 90s

**Cách fix:**

1. Check backend logs cho errors:
```bash
docker-compose logs backend --tail=100 | findstr "ERROR\|SyntaxError\|Exception"
```

2. Nếu có syntax error trong views.py:
```bash
# Restore file gốc từ container
docker cp maintenance_ops_backend:/app/app/views.py backend/app/views.py

# Restart backend
docker-compose restart backend
```

3. Check xem backend có đang chạy:
```bash
docker-compose ps backend
```

### ❌ Request quá chậm (> 90s)

Nếu request vẫn timeout sau 90s, cần optimize backend:

1. **Tăng timeout tạm thời** (quick fix):
   - Sửa `nginx/default.conf`: đổi `90s` thành `180s`
   - Restart: `docker-compose restart nginx`

2. **Optimize backend** (long-term):
   - Add database indexes
   - Optimize PersonnelTaskViewSet.update() 
   - Move heavy operations to background tasks

### ✅ Backend file bị lỗi - Cách restore

**Option 1: Từ Docker container** (KHUYÊN DÙNG)
```bash
docker cp maintenance_ops_backend:/app/app/views.py backend/app/views.py
docker-compose restart backend
```

**Option 2: Từ Git** (nếu có)
```bash
git checkout backend/app/views.py
docker-compose restart backend
```

**Option 3: Restore từ backup** (nếu có file backup tốt)
```bash
# Check xem có backup không
dir backend\app\views.py*

# Nếu có views.py.orig hoặc views.py.bak tốt
copy backend\app\views.py.orig backend\app\views.py
```

## Expected Results

Sau khi fix:
- ✅ **Không còn 502 Bad Gateway** - nginx timeout đã tăng lên 90s
- ✅ **Request complete** - trong < 90s cho hầu hết cases
- ✅ **Backend running** - không có syntax errors
- ✅ **Data được lưu đúng** - khi update thành công

## Monitoring

### Check request timing
```bash
# Trong browser DevTools > Network tab
# Xem timing của PATCH /api/personnel/tasks/{id}/
# - Wait time: < 90s
- Response time: < 5s (ideal)
```

### Check nginx access logs
```bash
docker-compose logs nginx | findstr "personnel/tasks"
```

### Check backend performance
```bash
docker-compose logs backend | findstr "UPDATE"
```

## Bổ sung: Fix lỗi 404 vite.svg

### ✅ Đã fix (2026-02-12)

**Lỗi:** `GET https://maintenance-ops.dlez.cloud/vite.svg 404 (Not Found)`

**Nguyên nhân:** File `vite.svg` bị thiếu trong `frontend/public/` folder

**Giải pháp:**
1. Tạo file `frontend/public/vite.svg` với icon cho Maintenance Ops
2. Vite sẽ tự động copy từ `public/` vào `dist/` khi build

**Cần rebuild frontend:**
```bash
docker-compose build frontend
docker-compose up -d frontend
```

---

## Summary

| Item | Status | Action |
|------|--------|--------|
| Nginx config | ✅ DONE | Đã thêm timeout 90s cho `/api/personnel/tasks/` |
| Frontend icon | ✅ DONE | Đã thêm `vite.svg` vào public folder |
| Backend syntax | ⚠️ CHECK | Cần verify không có syntax errors |
| Deploy | ⏳ PENDING | Cần rebuild containers |
| Test | ⏳ PENDING | Cần test trên browser |

---

**Priority Actions:**
1. ⚠️ **KIỂM TRA BACKEND SYNTAX** - `python -m py_compile app/views.py`
2. 🔄 **REBUILD CONTAINERS** - `docker-compose build frontend && docker-compose up -d`
3. ✅ **TEST** - Thử update công việc trên browser

**Date**: 2026-02-12  
**Files Modified**: 
- ✅ `nginx/default.conf` 
- ✅ `frontend/public/vite.svg` (NEW)
- ✅ `frontend/index.html`
- ⚠️ `backend/app/views.py` (có thể cần restore)
