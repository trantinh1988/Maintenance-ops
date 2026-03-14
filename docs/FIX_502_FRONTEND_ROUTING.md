# Fix lỗi 502 Bad Gateway - Frontend Routing

## Vấn đề
```
GET https://maintenance-ops.dlez.cloud/assignments/construction 502 (Bad Gateway)
```

Khi truy cập các frontend routes như:
- `/assignments/construction`
- `/assignments/maintenance`
- `/assignments/incident`
- `/maintenance/*`
- `/incidents/*`
- etc.

Server trả về **502 Bad Gateway**.

## Nguyên nhân

### 1. Frontend SPA Routing không được config đúng
React Router sử dụng client-side routing, nhưng nginx cần được config để:
- Fallback tất cả routes về `index.html` (cho SPA)
- Không cố gắng tìm file tương ứng với route path

### 2. Frontend Container chưa sẵn sàng
- Nginx reverse proxy cố gắng proxy đến frontend:80 nhưng:
  - Frontend container chưa start xong
  - Frontend nginx chưa ready
  - Không có healthcheck để đảm bảo frontend ready

### 3. Proxy Configuration chưa tối ưu
- Thiếu error handling
- Thiếu retry logic
- Buffer settings chưa đủ

## Giải pháp đã áp dụng

### ✅ 1. Cải thiện Frontend Nginx Config

**File: `frontend/nginx.conf`**

**Thêm explicit SPA routes fallback:**
```nginx
# Ensure all SPA routes fallback to index.html
# This handles routes like /assignments/construction
location ~ ^/(assignments|maintenance|incidents|dashboard|buildings|equipment|users|reports|settings)/ {
    try_files $uri /index.html;
}
```

**Prevent caching index.html:**
```nginx
location = /index.html {
    add_header Cache-Control "no-cache, no-store, must-revalidate";
    add_header Pragma "no-cache";
    add_header Expires "0";
}
```

### ✅ 2. Thêm Healthcheck cho Frontend

**File: `frontend/Dockerfile`**

```dockerfile
# Create healthcheck endpoint
RUN echo "OK" > /usr/share/nginx/html/healthcheck.html

# Healthcheck
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://localhost/healthcheck.html || exit 1
```

**File: `docker-compose.yml`**

```yaml
frontend:
  healthcheck:
    test: ["CMD", "wget", "--quiet", "--tries=1", "--spider", "http://localhost/healthcheck.html"]
    interval: 10s
    timeout: 3s
    retries: 3
    start_period: 30s
```

### ✅ 3. Cải thiện Main Nginx Proxy

**File: `nginx/default.conf`**

**Thêm error handling:**
```nginx
# Error handling - retry if frontend is temporarily down
proxy_next_upstream error timeout http_502 http_503 http_504;
proxy_next_upstream_tries 3;

# Buffer settings to prevent 502
proxy_buffering on;
proxy_buffer_size 4k;
proxy_buffers 8 4k;
proxy_busy_buffers_size 8k;
```

### ✅ 4. Update Docker Compose Dependencies

```yaml
nginx:
  depends_on:
    frontend:
      condition: service_healthy  # Đợi frontend ready
    backend:
      condition: service_healthy
```

## Cách Deploy

### Bước 1: Backup (nếu cần)

```bash
cd "d:\New folder\Maintenance-ops"

# Backup nginx configs (optional)
copy nginx\default.conf nginx\default.conf.backup
copy frontend\nginx.conf frontend\nginx.conf.backup
```

### Bước 2: Rebuild All Containers

```bash
cd "d:\New folder\Maintenance-ops"

# Stop tất cả containers
docker-compose down

# Rebuild frontend và nginx (configs đã thay đổi)
docker-compose build --no-cache frontend nginx

# Start lại tất cả services
docker-compose up -d
```

**Lưu ý:** Build sẽ mất ~3-5 phút vì rebuild frontend từ đầu.

### Bước 3: Kiểm tra Container Health

```bash
# Check tất cả containers
docker-compose ps

# Nên thấy:
# NAME                       STATUS
# maintenance_ops_mysql      Up (healthy)
# maintenance_ops_backend    Up (healthy)
# maintenance_ops_frontend   Up (healthy)  <- Phải có (healthy)
# maintenance_ops_nginx      Up
```

**Nếu frontend không healthy:**
```bash
# Check logs
docker-compose logs frontend --tail=50

# Check healthcheck
docker inspect maintenance_ops_frontend | findstr -i "health"
```

### Bước 4: Test Frontend Routes

**Test từ command line:**
```bash
# Test healthcheck endpoint
curl -I http://localhost:3001/healthcheck.html
# Expected: HTTP/1.1 200 OK

# Test SPA route
curl -I http://localhost:3001/assignments/construction
# Expected: HTTP/1.1 200 OK (not 502!)
```

**Test trên browser:**
1. Mở https://maintenance-ops.dlez.cloud
2. Navigate đến các routes:
   - `/assignments/construction` ✅
   - `/assignments/maintenance` ✅
   - `/maintenance/plans` ✅
   - `/incidents` ✅
3. Hard refresh: `Ctrl + Shift + R`
4. Kiểm tra:
   - ✅ Page load thành công (không còn 502)
   - ✅ Routes hoạt động bình thường
   - ✅ Browser console không có errors

### Bước 5: Monitor Logs

```bash
# Watch logs real-time
docker-compose logs -f frontend nginx

# Nên thấy:
# frontend  | ... "GET /assignments/construction HTTP/1.1" 200
# nginx     | ... "GET /assignments/construction HTTP/1.1" 200
```

## Troubleshooting

### ❌ Frontend container không healthy

**Symptoms:**
```bash
docker-compose ps frontend
# Status: Up (unhealthy)
```

**Debug:**
```bash
# Check logs
docker-compose logs frontend

# Check healthcheck manually
docker exec maintenance_ops_frontend wget -O- http://localhost/healthcheck.html
# Expected: OK
```

**Fix:**
```bash
# Restart frontend
docker-compose restart frontend

# Nếu vẫn lỗi, rebuild
docker-compose build --no-cache frontend
docker-compose up -d frontend
```

### ❌ Vẫn thấy 502 sau deploy

**Possible causes:**
1. Frontend container chưa healthy
2. Browser cache
3. Nginx config syntax error

**Debug steps:**

1. **Check container status:**
```bash
docker-compose ps
# All services must be Up (healthy)
```

2. **Check nginx config syntax:**
```bash
docker-compose exec nginx nginx -t
# Expected: syntax is ok, test is successful
```

3. **Check frontend files:**
```bash
docker exec maintenance_ops_frontend ls -la /usr/share/nginx/html/
# Should see: index.html, assets/, healthcheck.html, vite.svg, etc.
```

4. **Check nginx access logs:**
```bash
docker-compose logs nginx | findstr "502"
# Look for patterns
```

5. **Clear browser cache:**
```
Ctrl + Shift + Delete
Hard refresh: Ctrl + Shift + R
```

### ❌ Frontend build failed

**Symptoms:**
```bash
docker-compose build frontend
# ERROR: failed to solve...
```

**Fix:**
```bash
# Clear Docker cache
docker builder prune -a

# Rebuild
docker-compose build --no-cache frontend
```

### ❌ Routes work but page is blank

**Cause:** React Router không match route

**Fix:** Kiểm tra `frontend/src/App.jsx` hoặc router config có route `/assignments/construction` không.

### ✅ Test Healthcheck Manually

```bash
# Test inside container
docker exec maintenance_ops_frontend wget -O- http://localhost/healthcheck.html
# Expected output: OK

# Test from nginx
docker exec maintenance_ops_nginx wget -O- http://frontend/healthcheck.html
# Expected output: OK

# Test from host
curl http://localhost:3001/healthcheck.html
# Expected output: OK
```

## Expected Results

### ✅ Sau khi fix thành công:

1. **All containers healthy:**
```bash
docker-compose ps
# frontend: Up (healthy)
# backend: Up (healthy)
# nginx: Up
# mysql: Up (healthy)
```

2. **No 502 errors:**
- `/assignments/construction` → 200 OK
- `/assignments/maintenance` → 200 OK
- `/maintenance/*` → 200 OK
- All frontend routes → 200 OK

3. **SPA routing works:**
- Direct URL access works
- Browser refresh works
- Browser back/forward works

4. **Healthcheck works:**
```bash
curl http://localhost:3001/healthcheck.html
# Output: OK
```

## Files Changed

| File | Changes | Impact |
|------|---------|--------|
| `frontend/nginx.conf` | ✅ Added explicit SPA routes<br>✅ Added index.html no-cache | Frontend routing |
| `frontend/Dockerfile` | ✅ Added healthcheck endpoint<br>✅ Added HEALTHCHECK directive | Container health |
| `docker-compose.yml` | ✅ Added frontend healthcheck<br>✅ Changed nginx dependency to service_healthy | Service orchestration |
| `nginx/default.conf` | ✅ Added proxy error handling<br>✅ Added retry logic<br>✅ Added buffer settings | Proxy reliability |

## Root Cause Analysis

**Vấn đề gốc:** Single Page Application (SPA) routing không được handle đúng trong production.

**Lý do:**
1. Frontend nginx chưa có explicit rules cho SPA routes
2. Main nginx proxy đến frontend nhưng không có error handling
3. Frontend container không có healthcheck → nginx proxy khi chưa ready

**Giải pháp:**
1. ✅ Configure frontend nginx để fallback tất cả routes về index.html
2. ✅ Thêm healthcheck để đảm bảo frontend ready trước khi nhận traffic
3. ✅ Thêm error handling trong main nginx để retry khi frontend temporarily down

---

**Date**: 2026-02-12  
**Priority**: HIGH (affects user navigation)  
**Status**: ✅ READY TO DEPLOY  
**Estimated Deploy Time**: 5-10 minutes  
**Estimated Downtime**: ~2 minutes (during restart)
