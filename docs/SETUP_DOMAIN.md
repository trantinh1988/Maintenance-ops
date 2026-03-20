# Hướng dẫn thiết lập Domain nội bộ cho Maintenance-Ops

## Tổng quan

Hệ thống được cấu hình để chạy qua domain nội bộ `maintenance-ops.local` với Nginx làm reverse proxy:
- **Frontend**: Truy cập qua `http://maintenance-ops.local/`
- **Backend API**: Truy cập qua `http://maintenance-ops.local/api/`
- **Ports**: Chỉ expose port 80 (Nginx), không expose port 3000 và 8000 ra ngoài

## Kiến trúc

```
Browser (mạng nội bộ) → Nginx (port 80, bind 0.0.0.0) → Frontend (port 3000) hoặc Backend (port 8000)
```

- Nginx route `/` → `frontend:3000`
- Nginx route `/api/` → `backend:8000/api/`
- Port 80 được bind với `0.0.0.0:80` để các máy trong mạng nội bộ có thể truy cập

## Các bước thiết lập

### 1. Cấu hình hosts file

#### 1.1. Trên máy Server (máy chạy Docker)

**Windows:**
- Mở Notepad với quyền Administrator
- Mở file: `C:\Windows\System32\drivers\etc\hosts`
- Thêm dòng:
```
127.0.0.1    maintenance-ops.local
```

**Linux/Mac:**
```bash
sudo nano /etc/hosts
# Thêm dòng:
127.0.0.1    maintenance-ops.local
```

#### 1.2. Trên các máy Client trong mạng nội bộ

**Bước 1:** Tìm IP của máy Server
```bash
# Windows
ipconfig
# Tìm IPv4 Address (ví dụ: 192.168.1.100)

# Linux/Mac
ifconfig
# hoặc
ip addr show
```

**Bước 2:** Cấu hình hosts file trên mỗi máy client

**Windows:**
- Mở Notepad với quyền Administrator
- Mở file: `C:\Windows\System32\drivers\etc\hosts`
- Thêm dòng (thay `<IP_SERVER>` bằng IP thực của máy server):
```
<IP_SERVER>    maintenance-ops.local
```
Ví dụ: `192.168.1.100    maintenance-ops.local`

**Linux/Mac:**
```bash
sudo nano /etc/hosts
# Thêm dòng (thay <IP_SERVER> bằng IP thực của máy server):
<IP_SERVER>    maintenance-ops.local
```

**Lưu ý:** 
- Mỗi máy client cần cấu hình hosts file riêng
- IP của máy server phải là IP trong mạng nội bộ (ví dụ: 192.168.x.x)
- Đảm bảo firewall cho phép port 80 từ các máy trong mạng

### 2. Khởi động hệ thống

```bash
# Build và khởi động tất cả services
docker compose up -d --build

# Xem logs
docker compose logs -f

# Kiểm tra trạng thái
docker compose ps
```

### 3. Truy cập hệ thống

Mở trình duyệt và truy cập:
- **Frontend**: http://maintenance-ops.local
- **Backend API**: http://maintenance-ops.local/api/

### 4. Kiểm tra hoạt động

1. **Kiểm tra Nginx:**
```bash
docker compose logs nginx
```

2. **Kiểm tra Frontend:**
```bash
docker compose logs frontend
```

3. **Kiểm tra Backend:**
```bash
docker compose logs backend
```

4. **Test API:**
```bash
curl http://maintenance-ops.local/api/
```

## Cấu trúc file

```
Maintenance-ops/
├── docker-compose.yml          # Cấu hình Docker services
├── nginx/
│   └── default.conf            # Cấu hình Nginx reverse proxy
├── frontend/
│   ├── vite.config.js          # Cấu hình Vite với allowedHosts
│   └── src/
│       └── utils/
│           └── api.js          # Sử dụng relative path /api/
└── backend/
    └── maintenance_ops/
        └── settings.py         # ALLOWED_HOSTS và CORS config
```

## Troubleshooting

### Lỗi: "This site can't be reached"

**Nguyên nhân:** Chưa cấu hình hosts file hoặc domain không đúng.

**Giải pháp:**
1. Kiểm tra file hosts đã có `127.0.0.1 maintenance-ops.local`
2. Flush DNS cache:
   - Windows: `ipconfig /flushdns`
   - Linux/Mac: `sudo dscacheutil -flushcache`

### Lỗi: "502 Bad Gateway"

**Nguyên nhân:** Backend hoặc Frontend chưa sẵn sàng.

**Giải pháp:**
```bash
# Kiểm tra services đang chạy
docker compose ps

# Xem logs để tìm lỗi
docker compose logs backend
docker compose logs frontend

# Khởi động lại services
docker compose restart
```

### Lỗi: "Blocked request. This host ("maintenance-ops.local") is not allowed"

**Nguyên nhân:** Vite dev server chưa cho phép domain `maintenance-ops.local`.

**Giải pháp:**
- Kiểm tra `frontend/vite.config.js` đã có `maintenance-ops.local` trong `server.allowedHosts`
- Nếu chưa có, thêm vào:
```js
server: {
  allowedHosts: ['maintenance-ops.local', 'localhost', '.local']
}
```
- Restart frontend container:
```bash
docker compose restart frontend
```

### Lỗi CORS

**Nguyên nhân:** Backend chưa cho phép domain.

**Giải pháp:**
- Kiểm tra `ALLOWED_HOSTS` trong `backend/maintenance_ops/settings.py`
- Đảm bảo có `'maintenance-ops.local'` trong danh sách

### API không hoạt động

**Nguyên nhân:** Frontend đang dùng localhost thay vì relative path.

**Giải pháp:**
- Kiểm tra `frontend/src/utils/api.js` đang dùng relative path `/api`
- Clear browser cache và reload

## Development vs Production

### Development (hiện tại)
- `CORS_ALLOW_ALL_ORIGINS = True`
- `ALLOWED_HOSTS = ['*']`
- `DEBUG = True`

### Production (nên cấu hình)
- Chỉ định rõ `CORS_ALLOWED_ORIGINS`
- Chỉ định rõ `ALLOWED_HOSTS` (bỏ `'*'`)
- `DEBUG = False`
- Sử dụng HTTPS với SSL certificate

## Lệnh hữu ích

```bash
# Khởi động
docker compose up -d

# Dừng
docker compose down

# Rebuild và khởi động
docker compose up -d --build

# Xem logs real-time
docker compose logs -f

# Restart một service cụ thể
docker compose restart nginx

# Vào container để debug
docker compose exec backend bash
docker compose exec nginx sh
```

## Ghi chú

- Port 3000 và 8000 không còn expose ra ngoài, chỉ dùng nội bộ trong Docker network
- Tất cả traffic đi qua Nginx trên port 80
- Frontend gọi API bằng relative path `/api/...` thay vì hardcode localhost
- Backend đã cấu hình để nhận request từ domain `maintenance-ops.local`
- Port 80 được bind với `0.0.0.0:80` để các máy trong mạng nội bộ có thể truy cập
- Các máy client cần cấu hình hosts file để trỏ `maintenance-ops.local` về IP của máy server

## Truy cập từ mạng nội bộ

### Yêu cầu:
1. Máy server phải trong cùng mạng LAN với các máy client
2. Firewall trên máy server phải cho phép port 80 từ các máy trong mạng
3. Mỗi máy client phải cấu hình hosts file để trỏ `maintenance-ops.local` về IP của máy server

### Kiểm tra kết nối:
```bash
# Từ máy client, ping để kiểm tra:
ping maintenance-ops.local

# Hoặc test HTTP:
curl http://maintenance-ops.local
```

### Mở Firewall (Windows Server):
```powershell
# Mở port 80 trong Windows Firewall
New-NetFirewallRule -DisplayName "Maintenance-Ops HTTP" -Direction Inbound -LocalPort 80 -Protocol TCP -Action Allow
```

### Mở Firewall (Linux Server):
```bash
# Ubuntu/Debian
sudo ufw allow 80/tcp

# CentOS/RHEL
sudo firewall-cmd --permanent --add-port=80/tcp
sudo firewall-cmd --reload
```
