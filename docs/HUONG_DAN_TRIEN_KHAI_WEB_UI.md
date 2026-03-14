# Hướng dẫn Triển khai Web UI trên Máy Khác

Tài liệu này hướng dẫn chi tiết cách triển khai Web UI của hệ thống Maintenance Ops trên một máy tính khác, cho phép nhiều người dùng truy cập từ các máy khác nhau trong cùng mạng LAN hoặc qua Internet.

---

## 📋 Mục lục

1. [Tổng quan](#tổng-quan)
2. [Yêu cầu hệ thống](#yêu-cầu-hệ-thống)
3. [Phương án triển khai](#phương-án-triển-khai)
4. [Hướng dẫn chi tiết từng phương án](#hướng-dẫn-chi-tiết-từng-phương-án)
5. [Cấu hình Firewall](#cấu-hình-firewall)
6. [Cấu hình Backend](#cấu-hình-backend)
7. [Kiểm tra và Troubleshooting](#kiểm-tra-và-troubleshooting)
8. [Bảo mật](#bảo-mật)

---

## 🎯 Tổng quan

Hệ thống Maintenance Ops bao gồm:
- **Backend**: Django REST API chạy trên port **8000**
- **Frontend**: React Web UI chạy trên port **3000** (development) hoặc **80** (production)

Để Web UI có thể truy cập từ máy khác, bạn cần:
1. Cấu hình Backend để chấp nhận kết nối từ các IP khác
2. Cấu hình Frontend để trỏ đến đúng địa chỉ Backend
3. Mở các port cần thiết trên Firewall
4. Đảm bảo Backend và Frontend có thể giao tiếp với nhau

---

## 💻 Yêu cầu hệ thống

### Máy chủ (Server)
- **OS**: Windows 10/11, Windows Server, Linux, hoặc macOS
- **RAM**: Tối thiểu 4GB (khuyến nghị 8GB)
- **Disk**: Tối thiểu 10GB trống
- **Network**: Có địa chỉ IP cố định trong mạng LAN hoặc có domain name (cho Internet)

### Máy khách (Client)
- **Browser**: Chrome, Firefox, Edge, Safari (phiên bản mới nhất)
- **Network**: Kết nối được với máy chủ qua mạng LAN hoặc Internet

---

## 🚀 Phương án triển khai

Có 3 phương án chính để triển khai Web UI trên máy khác:

### Phương án 1: Development Mode (Khuyến nghị cho LAN)
- Frontend và Backend chạy riêng biệt
- Dễ debug và phát triển
- Phù hợp cho mạng LAN nội bộ

### Phương án 2: Production Build với Nginx
- Frontend được build thành static files
- Nginx phục vụ Frontend và proxy API requests
- Phù hợp cho production và triển khai Internet

### Phương án 3: Docker Compose (Khuyến nghị cho Production)
- Tất cả chạy trong Docker containers
- Dễ quản lý và triển khai
- Phù hợp cho cả LAN và Internet

---

## 📖 Hướng dẫn chi tiết từng phương án

### Phương án 1: Development Mode (LAN)

#### Bước 1: Chuẩn bị trên máy chủ

**1.1. Lấy địa chỉ IP của máy chủ**

**Windows:**
```powershell
# Mở PowerShell và chạy:
ipconfig

# Tìm dòng "IPv4 Address" trong phần adapter đang kết nối
# Ví dụ: 192.168.1.100
```

**Linux/Mac:**
```bash
# Linux
ip addr show
# hoặc
ifconfig

# Mac
ifconfig | grep "inet "
```

**1.2. Cấu hình Backend để chấp nhận kết nối từ bên ngoài**

Chỉnh sửa file `backend/maintenance_ops/settings.py`:

```python
# Tìm dòng ALLOWED_HOSTS và thêm IP của máy chủ
ALLOWED_HOSTS = ['*']  # Hoặc ['192.168.1.100', 'localhost', '127.0.0.1']

# Đảm bảo CORS được cấu hình đúng
CORS_ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://192.168.1.100:3000",  # Thay bằng IP của máy chủ
    # Thêm các IP khác nếu cần
]

# Hoặc cho phép tất cả (chỉ dùng trong development)
CORS_ALLOW_ALL_ORIGINS = True
```

**1.3. Khởi động Backend**

**Windows:**
```powershell
cd backend
python manage.py runserver 0.0.0.0:8000
```

**Linux/Mac:**
```bash
cd backend
python manage.py runserver 0.0.0.0:8000
```

**Lưu ý**: Phải dùng `0.0.0.0` thay vì `localhost` để chấp nhận kết nối từ bên ngoài.

**1.4. Kiểm tra Backend đã chạy**

Mở trình duyệt trên máy chủ và truy cập:
```
http://localhost:8000/api/
```

Nếu thấy JSON response, Backend đã chạy thành công.

#### Bước 2: Cấu hình Frontend

**2.1. Tạo file `.env` trong thư mục `frontend/`**

Tạo file mới `frontend/.env` với nội dung:

```env
# Thay 192.168.1.100 bằng IP thực tế của máy chủ
VITE_API_URL=http://192.168.1.100:8000/api
```

**Lưu ý**: 
- Nếu Backend và Frontend chạy trên cùng máy nhưng muốn truy cập từ máy khác, vẫn dùng IP của máy chủ
- Nếu Backend và Frontend chạy trên máy khác nhau, dùng IP của máy chạy Backend

**2.2. Khởi động Frontend**

```bash
cd frontend
npm install  # Chỉ cần chạy lần đầu
npm run dev
```

Frontend sẽ chạy trên `http://0.0.0.0:3000` (có thể truy cập từ máy khác).

#### Bước 3: Cấu hình Firewall

**Windows Firewall:**

1. Mở **Windows Defender Firewall** (tìm trong Start Menu)
2. Click **Advanced settings**
3. Click **Inbound Rules** > **New Rule**
4. Chọn **Port** > Next
5. Chọn **TCP**, nhập port **8000** > Next
6. Chọn **Allow the connection** > Next
7. Chọn tất cả profiles > Next
8. Đặt tên: "Maintenance Ops Backend" > Finish

Lặp lại các bước trên cho port **3000** (Frontend).

**Hoặc dùng PowerShell (Admin):**
```powershell
# Mở port 8000 (Backend)
New-NetFirewallRule -DisplayName "Maintenance Ops Backend" -Direction Inbound -LocalPort 8000 -Protocol TCP -Action Allow

# Mở port 3000 (Frontend)
New-NetFirewallRule -DisplayName "Maintenance Ops Frontend" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow
```

**Linux (UFW):**
```bash
sudo ufw allow 8000/tcp
sudo ufw allow 3000/tcp
sudo ufw reload
```

**Linux (firewalld):**
```bash
sudo firewall-cmd --permanent --add-port=8000/tcp
sudo firewall-cmd --permanent --add-port=3000/tcp
sudo firewall-cmd --reload
```

#### Bước 4: Truy cập từ máy khác

Trên máy khách, mở trình duyệt và truy cập:

```
http://192.168.1.100:3000
```

(Thay `192.168.1.100` bằng IP thực tế của máy chủ)

---

### Phương án 2: Production Build với Nginx

Phương án này phù hợp khi bạn muốn:
- Triển khai production
- Chỉ cần mở 1 port (80 hoặc 443)
- Sử dụng domain name

#### Bước 1: Build Frontend

**1.1. Cấu hình API URL**

Tạo file `frontend/.env.production`:

```env
# Thay bằng IP hoặc domain của máy chủ Backend
VITE_API_URL=http://192.168.1.100:8000/api

# Hoặc nếu dùng domain:
# VITE_API_URL=http://api.yourdomain.com/api
```

**1.2. Build Frontend**

```bash
cd frontend
npm install
npm run build
```

Sau khi build xong, thư mục `frontend/dist/` sẽ chứa các file static.

#### Bước 2: Cài đặt và cấu hình Nginx

**2.1. Cài đặt Nginx**

**Windows:**
- Tải từ: https://nginx.org/en/download.html
- Giải nén vào thư mục (ví dụ: `C:\nginx`)
- Chạy `nginx.exe` từ thư mục đó

**Linux (Ubuntu/Debian):**
```bash
sudo apt update
sudo apt install nginx
```

**Linux (CentOS/RHEL):**
```bash
sudo yum install nginx
# hoặc
sudo dnf install nginx
```

**Mac:**
```bash
brew install nginx
```

**2.2. Cấu hình Nginx**

Tạo hoặc chỉnh sửa file cấu hình Nginx:

**Windows**: `C:\nginx\conf\nginx.conf`
**Linux**: `/etc/nginx/sites-available/maintenance-ops` hoặc `/etc/nginx/nginx.conf`
**Mac**: `/usr/local/etc/nginx/nginx.conf`

Thêm hoặc chỉnh sửa server block:

```nginx
server {
    listen 80;
    server_name _;  # Thay bằng domain nếu có

    # Root directory chứa Frontend build
    root /path/to/frontend/dist;  # Thay bằng đường dẫn thực tế
    index index.html;

    # Serve static files
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Proxy API requests đến Backend
    location /api/ {
        proxy_pass http://127.0.0.1:8000/api/;  # Nếu Backend trên cùng máy
        # proxy_pass http://192.168.1.100:8000/api/;  # Nếu Backend trên máy khác
        
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        
        # CORS headers (nếu cần)
        add_header Access-Control-Allow-Origin *;
        add_header Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS";
        add_header Access-Control-Allow-Headers "Authorization, Content-Type";
    }

    # Cache static assets
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
```

**2.3. Copy Frontend build vào thư mục Nginx**

**Windows:**
```powershell
# Copy toàn bộ nội dung thư mục dist vào thư mục html của Nginx
xcopy /E /I frontend\dist C:\nginx\html
```

**Linux/Mac:**
```bash
# Copy vào thư mục web root
sudo cp -r frontend/dist/* /var/www/html/
# hoặc
sudo cp -r frontend/dist/* /usr/share/nginx/html/
```

**2.4. Khởi động Nginx**

**Windows:**
```powershell
cd C:\nginx
.\nginx.exe
```

**Linux:**
```bash
sudo systemctl start nginx
sudo systemctl enable nginx  # Tự động khởi động khi boot
```

**Mac:**
```bash
sudo nginx
```

**2.5. Kiểm tra cấu hình**

```bash
# Linux/Mac
sudo nginx -t

# Windows
nginx.exe -t
```

#### Bước 3: Cấu hình Backend

Đảm bảo Backend đã được cấu hình để chấp nhận kết nối từ Nginx (thường là localhost nếu cùng máy).

Chạy Backend:
```bash
cd backend
python manage.py runserver 0.0.0.0:8000
```

#### Bước 4: Mở Firewall

Chỉ cần mở port **80** (hoặc **443** nếu dùng HTTPS):

**Windows PowerShell (Admin):**
```powershell
New-NetFirewallRule -DisplayName "Maintenance Ops Web" -Direction Inbound -LocalPort 80 -Protocol TCP -Action Allow
```

**Linux:**
```bash
sudo ufw allow 80/tcp
```

#### Bước 5: Truy cập

Từ máy khác, truy cập:
```
http://192.168.1.100
```

(Thay bằng IP hoặc domain của máy chủ)

---

### Phương án 3: Docker Compose (Khuyến nghị)

Phương án này đơn giản nhất và dễ quản lý nhất.

#### Bước 1: Cấu hình Docker Compose

Chỉnh sửa file `docker-compose.yml`:

```yaml
services:
  mysql:
    # ... giữ nguyên ...
    ports:
      - "3307:3306"  # Có thể đổi port nếu cần

  backend:
    # ... giữ nguyên ...
    ports:
      - "8000:8000"  # Đảm bảo bind với 0.0.0.0
    environment:
      # ... giữ nguyên ...
      ALLOWED_HOSTS: "*"  # Hoặc danh sách IP cụ thể

  frontend:
    # ... giữ nguyên ...
    ports:
      - "3000:3000"  # Development
    # Hoặc nếu dùng Nginx trong Docker:
    # ports:
    #   - "80:80"
```

#### Bước 2: Cấu hình Frontend API URL

Tạo file `frontend/.env`:

```env
# Nếu Backend và Frontend cùng trong Docker network
VITE_API_URL=http://localhost:8000/api

# Hoặc nếu Backend trên máy khác
VITE_API_URL=http://192.168.1.100:8000/api
```

#### Bước 3: Khởi động Docker Compose

```bash
docker-compose up -d
```

#### Bước 4: Kiểm tra

```bash
docker-compose ps
docker-compose logs -f
```

#### Bước 5: Truy cập

Từ máy khác:
```
http://192.168.1.100:3000
```

---

## 🔥 Cấu hình Firewall

### Windows Firewall

**Mở port bằng GUI:**
1. Windows Defender Firewall > Advanced settings
2. Inbound Rules > New Rule
3. Port > TCP > Nhập port > Allow

**Mở port bằng PowerShell (Admin):**
```powershell
# Backend
New-NetFirewallRule -DisplayName "Maintenance Ops Backend" -Direction Inbound -LocalPort 8000 -Protocol TCP -Action Allow

# Frontend (Development)
New-NetFirewallRule -DisplayName "Maintenance Ops Frontend" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow

# Web (Production với Nginx)
New-NetFirewallRule -DisplayName "Maintenance Ops Web" -Direction Inbound -LocalPort 80 -Protocol TCP -Action Allow
```

### Linux Firewall

**UFW:**
```bash
sudo ufw allow 8000/tcp
sudo ufw allow 3000/tcp
sudo ufw allow 80/tcp
sudo ufw reload
sudo ufw status
```

**firewalld:**
```bash
sudo firewall-cmd --permanent --add-port=8000/tcp
sudo firewall-cmd --permanent --add-port=3000/tcp
sudo firewall-cmd --permanent --add-port=80/tcp
sudo firewall-cmd --reload
```

### Router/Firewall mạng

Nếu máy chủ nằm sau router, cần cấu hình **Port Forwarding**:

1. Đăng nhập vào router (thường là `192.168.1.1` hoặc `192.168.0.1`)
2. Tìm mục **Port Forwarding** hoặc **Virtual Server**
3. Thêm rule:
   - **External Port**: 8000 (hoặc 3000, 80)
   - **Internal IP**: IP của máy chủ (ví dụ: 192.168.1.100)
   - **Internal Port**: 8000 (hoặc 3000, 80)
   - **Protocol**: TCP

---

## ⚙️ Cấu hình Backend

### 1. Cấu hình ALLOWED_HOSTS

File `backend/maintenance_ops/settings.py`:

```python
# Cho phép tất cả (chỉ dùng trong development)
ALLOWED_HOSTS = ['*']

# Hoặc chỉ định cụ thể (khuyến nghị cho production)
ALLOWED_HOSTS = [
    'localhost',
    '127.0.0.1',
    '192.168.1.100',  # IP của máy chủ
    'yourdomain.com',  # Domain nếu có
]
```

### 2. Cấu hình CORS

```python
# Cho phép tất cả origins (development)
CORS_ALLOW_ALL_ORIGINS = True

# Hoặc chỉ định cụ thể (production)
CORS_ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://192.168.1.100:3000",
    "http://yourdomain.com",
]
```

### 3. Chạy Backend với 0.0.0.0

**Quan trọng**: Phải dùng `0.0.0.0` thay vì `localhost`:

```bash
python manage.py runserver 0.0.0.0:8000
```

Hoặc trong Docker, đảm bảo port mapping đúng:
```yaml
ports:
  - "8000:8000"  # Đúng
  # KHÔNG dùng: "127.0.0.1:8000:8000"
```

---

## 🔍 Kiểm tra và Troubleshooting

### Kiểm tra kết nối

**1. Kiểm tra Backend từ máy chủ:**
```bash
curl http://localhost:8000/api/
# hoặc mở trình duyệt: http://localhost:8000/api/
```

**2. Kiểm tra Backend từ máy khác:**
```bash
# Thay 192.168.1.100 bằng IP thực tế
curl http://192.168.1.100:8000/api/
```

**3. Kiểm tra Frontend:**
```bash
curl http://192.168.1.100:3000
```

**4. Kiểm tra port đã mở:**

**Windows:**
```powershell
netstat -an | findstr :8000
netstat -an | findstr :3000
```

**Linux/Mac:**
```bash
netstat -an | grep :8000
netstat -an | grep :3000
# hoặc
ss -tulpn | grep :8000
```

### Troubleshooting

#### Lỗi: "Connection refused" hoặc "Cannot connect"

**Nguyên nhân có thể:**
1. Backend chưa chạy hoặc chạy sai địa chỉ
2. Firewall chưa mở port
3. IP không đúng

**Giải pháp:**
1. Kiểm tra Backend đang chạy: `netstat -an | findstr :8000`
2. Đảm bảo Backend chạy với `0.0.0.0:8000`
3. Kiểm tra Firewall đã mở port
4. Kiểm tra IP của máy chủ

#### Lỗi: CORS error trong browser console

**Nguyên nhân:** Backend chưa cấu hình CORS đúng

**Giải pháp:**
1. Kiểm tra `CORS_ALLOWED_ORIGINS` trong `settings.py`
2. Đảm bảo đã thêm IP/domain của Frontend
3. Hoặc tạm thời dùng `CORS_ALLOW_ALL_ORIGINS = True` (chỉ development)

#### Lỗi: "Network Error" hoặc "Failed to fetch"

**Nguyên nhân có thể:**
1. API URL trong Frontend không đúng
2. Backend không chạy
3. Firewall chặn

**Giải pháp:**
1. Kiểm tra file `.env` trong Frontend
2. Kiểm tra console browser (F12) để xem URL đang được gọi
3. Kiểm tra Backend đang chạy

#### Lỗi: "ALLOWED_HOSTS" trong Django

**Nguyên nhân:** IP/domain không có trong `ALLOWED_HOSTS`

**Giải pháp:**
Thêm IP/domain vào `ALLOWED_HOSTS` trong `settings.py`:
```python
ALLOWED_HOSTS = ['*']  # Hoặc thêm IP cụ thể
```

#### Frontend không load từ máy khác

**Nguyên nhân:** Vite dev server chỉ bind với localhost

**Giải pháp:**
Đảm bảo `vite.config.js` có:
```javascript
server: {
  host: '0.0.0.0',  // Quan trọng!
  port: 3000,
}
```

---

## 🔐 Bảo mật

### Khuyến nghị cho Production

1. **Không dùng `ALLOWED_HOSTS = ['*']`**
   - Chỉ định cụ thể IP/domain

2. **Không dùng `CORS_ALLOW_ALL_ORIGINS = True`**
   - Chỉ định cụ thể origins được phép

3. **Sử dụng HTTPS**
   - Cài đặt SSL certificate
   - Cấu hình Nginx với SSL
   - Redirect HTTP sang HTTPS

4. **Thay đổi mật khẩu mặc định**
   - Đổi mật khẩu admin ngay sau khi triển khai

5. **Giới hạn IP truy cập (nếu có thể)**
   - Cấu hình Firewall chỉ cho phép IP cụ thể

6. **Cập nhật thường xuyên**
   - Cập nhật dependencies
   - Cập nhật hệ điều hành

### Cấu hình HTTPS với Nginx

**1. Cài đặt SSL certificate (Let's Encrypt):**

```bash
# Linux
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com
```

**2. Cấu hình Nginx với SSL:**

```nginx
server {
    listen 80;
    server_name yourdomain.com;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name yourdomain.com;

    ssl_certificate /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;

    # ... phần cấu hình khác ...
}
```

---

## 📝 Tóm tắt các bước nhanh

### Development Mode (LAN)

1. ✅ Lấy IP máy chủ: `ipconfig` (Windows) hoặc `ifconfig` (Linux/Mac)
2. ✅ Cấu hình Backend: `ALLOWED_HOSTS = ['*']` và `CORS_ALLOW_ALL_ORIGINS = True`
3. ✅ Chạy Backend: `python manage.py runserver 0.0.0.0:8000`
4. ✅ Tạo `frontend/.env`: `VITE_API_URL=http://IP_MÁY_CHỦ:8000/api`
5. ✅ Chạy Frontend: `npm run dev`
6. ✅ Mở Firewall: Port 8000 và 3000
7. ✅ Truy cập: `http://IP_MÁY_CHỦ:3000`

### Production với Nginx

1. ✅ Build Frontend: `npm run build`
2. ✅ Cấu hình Nginx: Proxy `/api/` đến Backend
3. ✅ Copy `frontend/dist/` vào thư mục web root của Nginx
4. ✅ Chạy Backend: `python manage.py runserver 0.0.0.0:8000`
5. ✅ Khởi động Nginx
6. ✅ Mở Firewall: Port 80
7. ✅ Truy cập: `http://IP_MÁY_CHỦ`

---

## 📞 Hỗ trợ

Nếu gặp vấn đề, kiểm tra:
1. Logs của Backend: `backend/logs/django.log`
2. Console của Browser (F12)
3. Network tab trong Browser DevTools
4. Logs của Nginx (nếu dùng): `/var/log/nginx/error.log`

---

**Chúc bạn triển khai thành công!** 🎉
