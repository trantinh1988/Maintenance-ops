# Setup Public Domains - Hướng Dẫn

## Tổng quan

Cấu hình 2 domains public:
1. **baotri.giabaosecurity.vn** - Domain chính
2. **maintenance-ops.dlez.cloud** - Domain backup

---

## ✅ Đã Hoàn Thành

### 1. Nginx Configuration

**File: `nginx/default.conf`**

```nginx
server {
    listen 80;
    server_name baotri.giabaosecurity.vn maintenance-ops.dlez.cloud maintenance-ops.local;
    ...
}
```

**Thay đổi:**
- ✅ Thêm `baotri.giabaosecurity.vn`
- ✅ Thêm `maintenance-ops.dlez.cloud`
- ✅ Giữ `maintenance-ops.local` cho dev

### 2. Vite Configuration

**File: `frontend/vite.config.js`**

```javascript
allowedHosts: [
  'baotri.giabaosecurity.vn',
  'maintenance-ops.dlez.cloud',
  'maintenance-ops.local',
  'localhost',
  '.local'
]
```

### 3. Backend Configuration

**File: `backend/maintenance_ops/settings.py`**

```python
ALLOWED_HOSTS = ['*']  # Đã OK
CORS_ALLOW_ALL_ORIGINS = True  # Đã OK
```

Không cần thay đổi - đã support all domains.

---

## 🌐 DNS Configuration

### Bước 1: Point DNS Records

Bạn cần config DNS cho 2 domains trỏ về IP máy ảo:

#### Domain 1: baotri.giabaosecurity.vn

**Tại DNS provider (GoDaddy/Cloudflare/etc):**

```
Type: A Record
Name: baotri
Value: [IP_MÁY_ẢO_CỦA_BẠN]
TTL: 3600 (1 hour)
```

**Ví dụ:**
```
A    baotri    123.45.67.89
```

#### Domain 2: maintenance-ops.dlez.cloud

**Tại Cloudflare (dlez.cloud):**

```
Type: A Record
Name: maintenance-ops
Value: [IP_MÁY_ẢO_CỦA_BẠN]
TTL: Auto
Proxy Status: Proxied (orange cloud) hoặc DNS only (gray cloud)
```

**Lưu ý:**
- **Proxied (🟠)**: Traffic đi qua Cloudflare (có DDoS protection, caching)
- **DNS only (⚪)**: Traffic trực tiếp đến server

**Khuyên dùng:** Proxied để có bảo vệ và performance

### Bước 2: Verify DNS

```bash
# Check DNS đã propagate chưa
nslookup baotri.giabaosecurity.vn
nslookup maintenance-ops.dlez.cloud

# Hoặc dùng online tool
# https://dnschecker.org/
```

**Expected:**
```
Name:    baotri.giabaosecurity.vn
Address: [IP_MÁY_ẢO]

Name:    maintenance-ops.dlez.cloud  
Address: [IP_MÁY_ẢO]
```

**Thời gian propagate:** 5 phút - 24 giờ (tùy provider)

---

## 🔒 SSL/HTTPS Configuration (Quan Trọng!)

### Option 1: Cloudflare SSL (Khuyên dùng cho dlez.cloud)

**Nếu dùng Cloudflare Proxy (orange cloud):**

1. **Cloudflare Dashboard → SSL/TLS:**
   - Mode: **Flexible** (đơn giản, không cần cert trên server)
   - Hoặc **Full**: Cần self-signed cert trên server
   - Hoặc **Full (Strict)**: Cần valid cert trên server

2. **Khuyên dùng: Flexible mode**
   - Cloudflare ↔ Client: HTTPS (SSL)
   - Cloudflare ↔ Server: HTTP (port 80)
   - Không cần config gì thêm trên server

**Access:**
- https://maintenance-ops.dlez.cloud (HTTPS tự động)
- http://maintenance-ops.dlez.cloud (redirect to HTTPS)

### Option 2: Let's Encrypt (Cho cả 2 domains)

**Nếu muốn HTTPS trên server (recommended for production):**

#### Bước 1: Install Certbot

```bash
# Trên Ubuntu/Debian
sudo apt update
sudo apt install certbot python3-certbot-nginx

# Trên CentOS/RHEL
sudo yum install certbot python3-certbot-nginx
```

#### Bước 2: Stop Nginx (tạm thời)

```bash
docker-compose stop nginx
```

#### Bước 3: Tạo SSL Certificates

```bash
# Cho cả 2 domains
sudo certbot certonly --standalone \
  -d baotri.giabaosecurity.vn \
  -d maintenance-ops.dlez.cloud \
  --email your-email@example.com \
  --agree-tos \
  --non-interactive

# Hoặc từng domain riêng lẻ
sudo certbot certonly --standalone -d baotri.giabaosecurity.vn
sudo certbot certonly --standalone -d maintenance-ops.dlez.cloud
```

**Certificates sẽ được lưu tại:**
```
/etc/letsencrypt/live/baotri.giabaosecurity.vn/fullchain.pem
/etc/letsencrypt/live/baotri.giabaosecurity.vn/privkey.pem
/etc/letsencrypt/live/maintenance-ops.dlez.cloud/fullchain.pem
/etc/letsencrypt/live/maintenance-ops.dlez.cloud/privkey.pem
```

#### Bước 4: Update Nginx Config

**File: `nginx/default.conf`**

```nginx
# HTTP → HTTPS redirect
server {
    listen 80;
    server_name baotri.giabaosecurity.vn maintenance-ops.dlez.cloud;
    
    # Redirect to HTTPS
    return 301 https://$host$request_uri;
}

# HTTPS server
server {
    listen 443 ssl http2;
    server_name baotri.giabaosecurity.vn maintenance-ops.dlez.cloud;

    # SSL certificates
    ssl_certificate /etc/letsencrypt/live/baotri.giabaosecurity.vn/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/baotri.giabaosecurity.vn/privkey.pem;
    
    # SSL configuration
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;
    
    # ... rest of your current config ...
}
```

#### Bước 5: Mount SSL Certificates trong Docker

**File: `docker-compose.yml`**

```yaml
nginx:
  volumes:
    - ./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro
    - /etc/letsencrypt:/etc/letsencrypt:ro  # Add this line
```

#### Bước 6: Auto-renewal

```bash
# Test renewal
sudo certbot renew --dry-run

# Setup cron job for auto-renewal
sudo crontab -e

# Add this line:
0 0 1 * * certbot renew --quiet && docker-compose restart nginx
```

### Option 3: Cloudflare Origin Certificates

**Nếu dùng Cloudflare Proxy:**

1. **Cloudflare Dashboard → SSL/TLS → Origin Server**
2. Click "Create Certificate"
3. Choose domains: `*.giabaosecurity.vn`, `*.dlez.cloud`
4. Validity: 15 years
5. Download certificate files:
   - Origin Certificate (save as `origin-cert.pem`)
   - Private Key (save as `origin-key.pem`)

6. **Copy to server:**
```bash
mkdir -p /etc/ssl/cloudflare
# Upload origin-cert.pem và origin-key.pem
```

7. **Update nginx config:**
```nginx
ssl_certificate /etc/ssl/cloudflare/origin-cert.pem;
ssl_certificate_key /etc/ssl/cloudflare/origin-key.pem;
```

8. **Cloudflare SSL Mode:** Full (strict)

---

## 🔧 Firewall Configuration

### Mở Ports trên Máy Ảo

```bash
# Cho HTTP (port 80)
sudo ufw allow 80/tcp

# Cho HTTPS (port 443) - nếu dùng SSL
sudo ufw allow 443/tcp

# Verify
sudo ufw status
```

**Expected:**
```
80/tcp     ALLOW       Anywhere
443/tcp    ALLOW       Anywhere (if using SSL)
```

---

## 📝 Deploy với Domains Mới

### Bước 1: Deploy Code

```bash
cd "d:\New folder\Maintenance-ops"

# Copy lên máy ảo (nếu develop trên local)
# scp -r . user@your-vm-ip:/path/to/maintenance-ops

# Hoặc git pull nếu dùng git
# git pull origin main
```

### Bước 2: Update & Rebuild

```bash
# Trên máy ảo
cd /path/to/maintenance-ops

# Stop containers
docker-compose down

# Rebuild với config mới
docker-compose build --no-cache frontend nginx

# Start
docker-compose up -d

# Check
docker-compose ps
```

### Bước 3: Verify Access

**Test từ máy local:**

```bash
# Test HTTP
curl -I http://baotri.giabaosecurity.vn
curl -I http://maintenance-ops.dlez.cloud

# Expected: HTTP/1.1 200 OK
```

**Test trên browser:**
1. http://baotri.giabaosecurity.vn
2. http://maintenance-ops.dlez.cloud
3. https://maintenance-ops.dlez.cloud (nếu có SSL)

**Expected:**
- ✅ Homepage loads
- ✅ Can login
- ✅ All features work

---

## 🌟 Production Best Practices

### 1. Enable HTTPS (Highly Recommended)

```
☑️ Use Cloudflare SSL (easiest)
☑️ Or Let's Encrypt (free, auto-renew)
☑️ Or Cloudflare Origin Certificate
```

### 2. Security Headers

Already added in nginx config:
- ✅ X-Frame-Options: SAMEORIGIN
- ✅ X-Content-Type-Options: nosniff
- ✅ X-XSS-Protection

Consider adding:
```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header Content-Security-Policy "default-src 'self' 'unsafe-inline' 'unsafe-eval';" always;
```

### 3. Cloudflare Settings (for maintenance-ops.dlez.cloud)

**Recommended settings:**
- **SSL/TLS:** Full or Flexible
- **Speed → Auto Minify:** Check all (JS, CSS, HTML)
- **Caching:** Standard
- **Firewall:** Medium security level
- **DDoS Protection:** Auto enabled

### 4. Turn Off DEBUG in Production

**File: `backend/maintenance_ops/settings.py`**

```python
DEBUG = False  # Currently True - CHANGE IN PRODUCTION
```

**Or use environment variable:**

**File: `docker-compose.yml`**
```yaml
backend:
  environment:
    DEBUG: "False"
```

### 5. Change SECRET_KEY

**File: `docker-compose.yml`**
```yaml
backend:
  environment:
    SECRET_KEY: "your-secure-random-key-here-change-this"
```

Generate random key:
```bash
python -c "import secrets; print(secrets.token_urlsafe(50))"
```

---

## 🧪 Testing Checklist

After DNS & deployment:

### DNS Tests:
- [ ] `nslookup baotri.giabaosecurity.vn` returns correct IP
- [ ] `nslookup maintenance-ops.dlez.cloud` returns correct IP
- [ ] DNS propagation complete (check dnschecker.org)

### HTTP Access Tests:
- [ ] http://baotri.giabaosecurity.vn loads
- [ ] http://maintenance-ops.dlez.cloud loads
- [ ] Homepage displays correctly
- [ ] Can login on both domains
- [ ] All features work on both domains

### HTTPS Tests (if configured):
- [ ] https://baotri.giabaosecurity.vn loads
- [ ] https://maintenance-ops.dlez.cloud loads
- [ ] SSL certificate valid
- [ ] No browser warnings
- [ ] HTTP redirects to HTTPS

### Security Tests:
- [ ] CORS works (API calls from frontend)
- [ ] File uploads work
- [ ] Media files download work
- [ ] No security warnings in console

---

## 📋 Files Changed

| File | Changes | Purpose |
|------|---------|---------|
| `nginx/default.conf` | ✅ Added 2 domains to server_name | Support public domains |
| `frontend/vite.config.js` | ✅ Added baotri.giabaosecurity.vn | Vite dev server (optional) |

**Lưu ý:** Vite config chỉ ảnh hưởng dev mode. Production build không cần.

---

## 🔄 Port Mapping

**Current setup:**

```
Internet → Your VM:3001 → Nginx Container:80 → Frontend/Backend
```

**Ensure VM port 3001 is accessible:**

```bash
# On VM
sudo ufw allow 3001/tcp

# Or if using different port, update docker-compose.yml:
nginx:
  ports:
    - "80:80"      # For HTTP
    - "443:443"    # For HTTPS (if using SSL)
```

**For production, recommended:**
```yaml
nginx:
  ports:
    - "80:80"      # HTTP
    - "443:443"    # HTTPS
```

Then access directly via:
- http://baotri.giabaosecurity.vn
- https://maintenance-ops.dlez.cloud

---

## 🚀 Quick Deploy for Domains

### Scenario 1: Đang develop local, deploy lên VM

```bash
# 1. Trên máy local, commit changes
git add .
git commit -m "Add public domains support"
git push

# 2. Trên máy ảo, pull changes
ssh user@your-vm-ip
cd /path/to/maintenance-ops
git pull

# 3. Deploy
docker-compose down
docker-compose build --no-cache frontend nginx
docker-compose up -d

# 4. Check
docker-compose ps
```

### Scenario 2: Code đã có sẵn trên VM

```bash
# Trên máy ảo
cd /path/to/maintenance-ops

# Deploy
docker-compose down
docker-compose build --no-cache frontend nginx
docker-compose up -d
```

---

## 🔍 Troubleshooting

### ❌ Domain không access được

**Debug steps:**

1. **Check DNS:**
```bash
nslookup baotri.giabaosecurity.vn
# Should return your VM IP
```

2. **Check VM IP:**
```bash
# On VM
curl ifconfig.me
# Compare with DNS result
```

3. **Check firewall:**
```bash
sudo ufw status
# Port 3001 or 80/443 should be allowed
```

4. **Check containers:**
```bash
docker-compose ps
# All should be Up (healthy)
```

5. **Check nginx logs:**
```bash
docker-compose logs nginx | grep "baotri\|maintenance-ops.dlez"
```

### ❌ CORS errors

**Symptom:** API calls blocked by CORS

**Fix:**
```python
# backend/maintenance_ops/settings.py
CORS_ALLOW_ALL_ORIGINS = True  # Should already be True
```

Or specific:
```python
CORS_ALLOWED_ORIGINS = [
    'http://baotri.giabaosecurity.vn',
    'https://baotri.giabaosecurity.vn',
    'http://maintenance-ops.dlez.cloud',
    'https://maintenance-ops.dlez.cloud',
]
```

### ❌ Cloudflare 502 Error

**Symptom:** "Error 502: Bad gateway" from Cloudflare

**Causes:**
1. Server not responding
2. Port blocked
3. SSL mismatch

**Fix:**

1. **Check server is running:**
```bash
docker-compose ps
curl -I http://localhost:3001
```

2. **Check Cloudflare SSL mode:**
- SSL/TLS → Overview → Encryption Mode
- Use: **Flexible** (if no SSL on server)

3. **Pause Cloudflare temporarily:**
- DNS → Click orange cloud (Proxied) → Gray cloud (DNS only)
- Test direct access
- If works: SSL mode issue

---

## 📊 Domain Access Matrix

| Domain | Protocol | Port | Status | Use Case |
|--------|----------|------|--------|----------|
| baotri.giabaosecurity.vn | HTTP | 80 | ✅ Ready | Main production domain |
| baotri.giabaosecurity.vn | HTTPS | 443 | ⏳ Setup SSL | Secure access |
| maintenance-ops.dlez.cloud | HTTP | 80 | ✅ Ready | Backup domain |
| maintenance-ops.dlez.cloud | HTTPS | 443 | ✅ Cloudflare | Via Cloudflare proxy |
| maintenance-ops.local | HTTP | 80 | ✅ Ready | Local development |

---

## 🎯 Recommended Setup

### For Production:

**Domain: baotri.giabaosecurity.vn**
- Use: Main domain
- SSL: Let's Encrypt
- Access: https://baotri.giabaosecurity.vn

**Domain: maintenance-ops.dlez.cloud**
- Use: Backup/alternative
- SSL: Cloudflare
- Access: https://maintenance-ops.dlez.cloud

### For Development:

**Domain: maintenance-ops.local**
- Use: Local testing
- SSL: Not needed
- Access: http://maintenance-ops.local (hoặc http://localhost:3001)

---

## 📝 Post-Setup Checklist

- [ ] DNS records created for both domains
- [ ] DNS propagation verified
- [ ] Firewall ports opened (80, 443)
- [ ] Nginx config updated with domains
- [ ] Containers deployed
- [ ] HTTP access works on both domains
- [ ] HTTPS configured (optional but recommended)
- [ ] SSL certificates installed (if using HTTPS)
- [ ] Auto-renewal setup (for Let's Encrypt)
- [ ] Cloudflare settings configured (for dlez.cloud)
- [ ] DEBUG=False in production
- [ ] SECRET_KEY changed
- [ ] All features tested on both domains

---

## 🔗 Quick Reference

### Access URLs:

**Production:**
- http://baotri.giabaosecurity.vn
- http://maintenance-ops.dlez.cloud
- https://maintenance-ops.dlez.cloud (via Cloudflare)

**Development:**
- http://maintenance-ops.local
- http://localhost:3001

### Important IPs/Ports:

```
VM IP: [YOUR_VM_IP]
Nginx External Port: 3001 (or 80/443 for production)
Nginx Internal Port: 80
Backend Port: 8000 (internal only)
Frontend Port: 80 (internal only)
MySQL Port: 3307 (mapped to 3306)
```

---

## 🆘 Support Resources

**DNS Propagation Check:**
- https://dnschecker.org/

**SSL Certificate Check:**
- https://www.ssllabs.com/ssltest/

**Cloudflare Documentation:**
- https://developers.cloudflare.com/

**Let's Encrypt Documentation:**
- https://letsencrypt.org/docs/

---

**Date:** 2026-02-12  
**Status:** ✅ Domains configured  
**Next:** Setup DNS → Deploy → Configure SSL
