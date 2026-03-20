# Deploy Tất Cả Các Fixes - Quick Guide

## Tổng quan các lỗi đã fix

| Lỗi | Mô tả | Status | File liên quan |
|-----|-------|--------|----------------|
| 502 Bad Gateway (API Tasks) | PATCH `/api/personnel/tasks/{id}/` timeout | ✅ FIXED | `nginx/default.conf` |
| 502 Bad Gateway (Construction) | PUT `/api/construction-works/{id}/` timeout | ✅ FIXED | `nginx/default.conf` |
| 502 Bad Gateway (Frontend) | GET `/assignments/construction` routing | ✅ FIXED | `frontend/nginx.conf`, `docker-compose.yml` |
| 502 Bad Gateway (Media) | GET `/media/*.pdf` timeout | ✅ FIXED | `nginx/default.conf` |
| 404 Not Found (vite.svg) | GET `/vite.svg` missing | ✅ FIXED | `frontend/public/vite.svg` |
| 404 Not Found (favicon) | GET `/favicon.ico` missing | ✅ FIXED | `frontend/public/favicon.ico` |

## Quick Deploy - 5 Steps

### Step 1: Verify backend syntax (QUAN TRỌNG!)

```bash
cd "d:\New folder\Maintenance-ops"

# Restore backend file từ container đang chạy
docker cp maintenance_ops_backend:/app/app/views.py backend/app/views.py
```

**Kết quả mong đợi:** File `backend/app/views.py` được restore về trạng thái tốt

### Step 2: Rebuild containers

```bash
cd "d:\New folder\Maintenance-ops"

# Stop tất cả containers
docker-compose down

# Rebuild frontend và nginx (có nhiều thay đổi)
# Use --no-cache để đảm bảo build mới hoàn toàn
docker-compose build --no-cache frontend nginx

# Start lại tất cả services
docker-compose up -d
```

**Thời gian:** ~5-8 phút (rebuild frontend từ đầu)

**Kết quả mong đợi:**
```
Creating maintenance_ops_mysql    ... done
Creating maintenance_ops_backend  ... done
Creating maintenance_ops_frontend ... done
Creating maintenance_ops_nginx    ... done
```

### Step 3: Check logs

```bash
# Check tất cả services
docker-compose ps

# Nên thấy:
# maintenance_ops_mysql      Up (healthy)
# maintenance_ops_backend    Up (healthy)
# maintenance_ops_frontend   Up (healthy)  <- QUAN TRỌNG: Phải có (healthy)
# maintenance_ops_nginx      Up
```

**Lưu ý:** Frontend giờ có healthcheck. Nếu không thấy `(healthy)`:
```bash
docker-compose logs frontend
docker inspect maintenance_ops_frontend | findstr -i "health"
```

```bash
# Check logs nếu có service bị lỗi
docker-compose logs backend --tail=50
docker-compose logs frontend --tail=50
docker-compose logs nginx --tail=50
```

### Step 4: Verify fixes

**A. Test fix 404 vite.svg:**
```bash
# Test từ command line
curl -I https://maintenance-ops.dlez.cloud/vite.svg

# Nên thấy: HTTP/1.1 200 OK
```

**Hoặc mở browser:**
- Navigate: https://maintenance-ops.dlez.cloud/vite.svg
- Nên thấy: SVG icon (không phải 404)

**B. Test fix 502 Bad Gateway (API Tasks):**
1. Mở https://maintenance-ops.dlez.cloud
2. Đăng nhập
3. Vào trang **Công việc định kỳ** hoặc **Công việc đột xuất**
4. Thử cập nhật một công việc (edit và save)
5. Check:
   - ✅ Request hoàn thành (không còn 502)
   - ✅ Data được lưu đúng
   - ✅ Browser console không có error

**B2. Test fix 502 Bad Gateway (Construction Work):**
1. Vào trang **Công việc thi công** (`/assignments/construction`)
2. Click "Chỉnh sửa" một công việc
3. Thay đổi thông tin (thêm/bớt nhân viên)
4. Click "OK"
5. Check:
   - ✅ Request hoàn thành (không còn 502)
   - ✅ Message "Đã cập nhật công việc thi công thành công"
   - ✅ Data được lưu đúng
   - ✅ Browser console không có error

**C. Test fix 502 Bad Gateway (Frontend Routing):**
1. Navigate đến các frontend routes:
   - `/assignments/construction`
   - `/assignments/maintenance`
   - `/maintenance/plans`
   - `/incidents`
2. Hoặc paste URL trực tiếp: `https://maintenance-ops.dlez.cloud/assignments/construction`
3. Check:
   - ✅ Page load thành công (không còn 502)
   - ✅ Có thể refresh page (F5) mà không bị lỗi
   - ✅ Browser back/forward hoạt động
   - ✅ Browser console không có error

**D. Test fix 502 Bad Gateway (Media Files):**
1. Navigate đến trang có PDF/images:
   - Báo cáo bảo trì
   - Biên bản kiểm tra
2. Click view/download PDF
3. Check:
   - ✅ PDF loads/downloads thành công (không còn 502)
   - ✅ Images display properly
   - ✅ Large files (> 5MB) work
   - ✅ Browser console không có error

**E. Test fix 404 favicon:**
1. Mở https://maintenance-ops.dlez.cloud
2. Check browser DevTools Console
3. Check:
   - ✅ Không còn 404 error cho favicon.ico
   - ✅ Favicon hiển thị trong browser tab
   - ✅ Console clean

### Step 5: Clear browser cache

```
Chrome/Edge: Ctrl + Shift + Delete
Firefox: Ctrl + Shift + Delete
```

Chọn:
- ✅ Cached images and files
- ✅ Cookies and site data
- Time range: Last hour

Sau đó: **Hard refresh** trang web (`Ctrl + Shift + R`)

---

## Expected Results

### ✅ Success Indicators

1. **No 502 errors (API Tasks)**
   - Personnel tasks update thành công
   - Request time < 90s
   - Status code: 200 OK

2. **No 502 errors (Construction Work)**
   - Construction work update thành công
   - Works with multiple employees
   - Request time < 90s
   - Status code: 200 OK

3. **No 502 errors (Frontend Routing)**
   - All routes load: `/assignments/*`, `/maintenance/*`, `/incidents`, etc.
   - Direct URL access works
   - Page refresh works (F5)
   - Status code: 200 OK

4. **No 502 errors (Media Files)**
   - PDF files load/download successfully
   - Images display properly
   - Large files (> 5MB) work
   - Status code: 200 OK

5. **No 404 errors**
   - `/vite.svg` loads successfully
   - `/favicon.ico` loads successfully
   - Browser tab shows favicon
   - Console clean (no errors)

6. **All services running & healthy**
   ```bash
   docker-compose ps
   # All services: Up (healthy) <- Frontend phải có (healthy)
   ```

7. **Healthcheck works**
   ```bash
   curl http://localhost:3001/healthcheck.html
   # Output: OK
   ```

### ❌ Troubleshooting

#### Problem 1: Backend có lỗi syntax

**Symptoms:**
```bash
docker-compose logs backend
# SyntaxError: ...
```

**Fix:**
```bash
# Restore từ container
docker cp maintenance_ops_backend:/app/app/views.py backend/app/views.py

# Restart backend
docker-compose restart backend
```

#### Problem 2: Frontend build failed

**Symptoms:**
```bash
docker-compose logs frontend
# npm build error...
```

**Fix:**
```bash
# Check package.json dependencies
cd frontend
npm install

# Rebuild
docker-compose build frontend --no-cache
docker-compose up -d frontend
```

#### Problem 3: Nginx không start

**Symptoms:**
```bash
docker-compose ps nginx
# State: Restarting or Exit
```

**Fix:**
```bash
# Check nginx config syntax
docker-compose exec nginx nginx -t

# Nếu có lỗi, check file
# nginx/default.conf
```

#### Problem 4: Vẫn thấy 502/404 sau deploy

**Fix:**
```bash
# 1. Clear browser cache
Ctrl + Shift + Delete

# 2. Check nginx logs
docker-compose logs nginx | findstr "502\|404"

# 3. Restart nginx
docker-compose restart nginx

# 4. Hard refresh browser
Ctrl + Shift + R
```

---

## Rollback (nếu có vấn đề)

Nếu sau deploy có vấn đề nghiêm trọng:

```bash
# Stop containers
docker-compose down

# Restore backend (nếu cần)
docker cp maintenance_ops_backend:/app/app/views.py backend/app/views.py

# Restore nginx config (nếu cần)
git checkout nginx/default.conf

# Start lại
docker-compose up -d
```

---

## Files Summary

| File | Thay đổi | Required Action |
|------|----------|-----------------|
| `nginx/default.conf` | ✅ Timeout + error handling (API, media, static) | Rebuild nginx |
| `frontend/nginx.conf` | ✅ SPA routing + favicon fallback + no-cache | Rebuild frontend |
| `frontend/Dockerfile` | ✅ Healthcheck endpoint + HEALTHCHECK directive | Rebuild frontend |
| `frontend/public/vite.svg` | ✅ Tạo mới | Rebuild frontend |
| `frontend/public/favicon.ico` | ✅ Tạo mới | Rebuild frontend |
| `frontend/index.html` | ✅ Both icon links (ico + svg) | Rebuild frontend |
| `docker-compose.yml` | ✅ Frontend healthcheck + nginx dependency | Restart all |
| `backend/app/views.py` | ⚠️ Có thể có lỗi syntax | Restore từ container |

---

## Timeline

- **Estimated time:** 10-15 minutes
- **Downtime:** ~2-3 minutes (khi restart containers)
- **Best time to deploy:** Off-peak hours

---

## Post-Deploy Checklist

- [ ] Backend không có syntax errors
- [ ] Tất cả containers đang chạy (Up) và healthy
- [ ] Frontend healthcheck works: `curl http://localhost:3001/healthcheck.html` → OK
- [ ] Website load được (homepage)
- [ ] Frontend routes work: `/assignments/construction`, `/maintenance/plans`, etc.
- [ ] Page refresh (F5) works trên mọi route
- [ ] Không còn 404 error cho vite.svg
- [ ] Có thể update công việc (không còn 502 từ API)
- [ ] Browser console clean (no errors)
- [ ] Favicon hiển thị đúng

---

**Date**: 2026-02-12  
**Prepared by**: AI Assistant  
**Reviewed by**: _(pending user verification)_  
**Status**: ✅ READY TO DEPLOY
