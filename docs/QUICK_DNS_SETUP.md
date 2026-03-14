# Quick DNS Setup Guide

## 🎯 Mục tiêu

Setup 2 domains để access hệ thống từ internet:
- **baotri.giabaosecurity.vn**
- **maintenance-ops.dlez.cloud**

---

## ✅ Step 1: Code đã sẵn sàng

Các file sau đã được update:

```
✅ nginx/default.conf          → Added both domains
✅ frontend/vite.config.js     → Added allowedHosts
✅ backend/settings.py         → ALLOWED_HOSTS=['*'] (OK)
```

**Không cần thay đổi code thêm!**

---

## 🌐 Step 2: Config DNS

### Domain 1: baotri.giabaosecurity.vn

**Tại DNS Provider (GoDaddy/Namecheap/etc):**

```
Type:  A
Name:  baotri
Value: [IP_MÁY_ẢO_CỦA_BẠN]
TTL:   3600
```

**Ví dụ cụ thể:**

| Type | Name | Value | TTL |
|------|------|-------|-----|
| A | baotri | 123.45.67.89 | 3600 |

### Domain 2: maintenance-ops.dlez.cloud

**Tại Cloudflare (cho dlez.cloud):**

```
Type:         A
Name:         maintenance-ops
Value:        [IP_MÁY_ẢO_CỦA_BẠN]
Proxy status: Proxied (🟠 orange cloud)
TTL:          Auto
```

**Trong Cloudflare Dashboard:**

1. Login → Select domain `dlez.cloud`
2. DNS → Add record
3. Fill in:
   - **Type:** A
   - **Name:** maintenance-ops
   - **IPv4 address:** [Your VM IP]
   - **Proxy status:** Proxied (click to enable orange cloud)
   - **TTL:** Auto
4. Click **Save**

**Khuyến nghị:** Dùng Proxied (orange cloud) để có:
- ✅ DDoS protection
- ✅ Free SSL/HTTPS
- ✅ Caching & CDN
- ✅ Faster loading

---

## 🔍 Step 3: Verify DNS

### Online Tools:

**Check DNS propagation:**
- https://dnschecker.org/
- https://www.whatsmydns.net/

**Enter:**
- `baotri.giabaosecurity.vn`
- `maintenance-ops.dlez.cloud`

**Expected result:**
```
✅ All regions show your VM IP
```

**Thời gian:** 5 phút - 24 giờ (thường < 1 giờ)

### Command Line:

**Windows:**
```cmd
nslookup baotri.giabaosecurity.vn
nslookup maintenance-ops.dlez.cloud
```

**Expected:**
```
Name:    baotri.giabaosecurity.vn
Address: [YOUR_VM_IP]

Name:    maintenance-ops.dlez.cloud
Address: [CLOUDFLARE_IP hoặc YOUR_VM_IP]
```

**Lưu ý:** Nếu dùng Cloudflare Proxied, DNS sẽ trả về Cloudflare IP (OK!)

---

## 🚀 Step 4: Deploy

### Option A: Deploy trên máy local (cho testing)

```bash
cd "d:\New folder\Maintenance-ops"

# Run deploy script
deploy_public_domains.bat
```

### Option B: Deploy trên máy ảo (production)

**1. Copy code lên máy ảo:**

```bash
# Cách 1: SCP/SFTP
scp -r "d:\New folder\Maintenance-ops" user@your-vm-ip:/path/to/

# Cách 2: Git
# (commit & push từ local, pull trên VM)
```

**2. Trên máy ảo, chạy deploy:**

```bash
cd /path/to/maintenance-ops

# Stop
docker-compose down

# Rebuild
docker-compose build --no-cache frontend nginx

# Start
docker-compose up -d

# Check
docker-compose ps
```

---

## 🔒 Step 5: Setup SSL (Cloudflare - Easiest)

**Chỉ cho maintenance-ops.dlez.cloud (đã dùng Cloudflare Proxied):**

### Cloudflare Dashboard:

1. **SSL/TLS → Overview**
2. **Encryption mode:** Select **Flexible**
   - Client ↔ Cloudflare: **HTTPS** (SSL)
   - Cloudflare ↔ Server: **HTTP** (no SSL needed)

**Xong! Auto có HTTPS.**

**Access:**
- https://maintenance-ops.dlez.cloud ← HTTPS works!
- http://maintenance-ops.dlez.cloud ← Cloudflare auto redirects to HTTPS

### For baotri.giabaosecurity.vn (Let's Encrypt):

**See:** [SETUP_PUBLIC_DOMAINS.md](SETUP_PUBLIC_DOMAINS.md) → Section "Let's Encrypt"

**Quick commands (on VM):**
```bash
# Install certbot
sudo apt install certbot python3-certbot-nginx

# Get certificate
sudo certbot certonly --standalone -d baotri.giabaosecurity.vn

# Update nginx config (add SSL block)
# Restart nginx
docker-compose restart nginx
```

---

## 🧪 Step 6: Test Access

### Test HTTP:

```bash
# From any machine
curl -I http://baotri.giabaosecurity.vn
curl -I http://maintenance-ops.dlez.cloud
```

**Expected:**
```
HTTP/1.1 200 OK
```

### Test in Browser:

Open:
1. http://baotri.giabaosecurity.vn
2. http://maintenance-ops.dlez.cloud (should redirect to HTTPS if Cloudflare Proxied)
3. https://maintenance-ops.dlez.cloud

**Expected:**
- ✅ Homepage loads
- ✅ Can login
- ✅ All features work

---

## 🎯 Checklist

**DNS:**
- [ ] Created A record for `baotri.giabaosecurity.vn`
- [ ] Created A record for `maintenance-ops.dlez.cloud`
- [ ] Cloudflare Proxied enabled for dlez.cloud
- [ ] DNS propagation verified (dnschecker.org)
- [ ] nslookup returns correct IP

**Deploy:**
- [ ] Code copied to VM (or pulled from git)
- [ ] Containers rebuilt and started
- [ ] `docker-compose ps` shows all healthy
- [ ] Firewall allows port 80 (and 443 if SSL)

**Access:**
- [ ] http://baotri.giabaosecurity.vn loads
- [ ] http://maintenance-ops.dlez.cloud loads
- [ ] https://maintenance-ops.dlez.cloud loads (Cloudflare)
- [ ] Can login on both domains
- [ ] All features work

**SSL (Optional but Recommended):**
- [ ] Cloudflare SSL mode set to Flexible (for dlez.cloud)
- [ ] Let's Encrypt cert installed (for giabaosecurity.vn)
- [ ] HTTPS access works
- [ ] HTTP redirects to HTTPS

---

## 📞 Support

**Issues?**

### ❌ DNS không resolve

**Check:**
```bash
nslookup baotri.giabaosecurity.vn
```

**Fix:** Wait for DNS propagation (up to 24h, usually < 1h)

### ❌ Site không load

**Check server:**
```bash
# On VM
docker-compose ps  # All should be Up (healthy)
curl http://localhost:3001
```

**Check firewall:**
```bash
sudo ufw status  # Port 80, 443 should be allowed
```

### ❌ Cloudflare 502 error

**Fix:**
- Cloudflare Dashboard → SSL/TLS → Encryption mode
- Change to: **Flexible**
- Wait 1 minute, test again

### ❌ CORS errors (API calls blocked)

**Already OK!** Backend config:
```python
CORS_ALLOW_ALL_ORIGINS = True
```

---

## 🔗 Quick Access

**After setup:**

| Domain | Access URL | Use |
|--------|-----------|-----|
| Production 1 | http://baotri.giabaosecurity.vn | Main domain |
| Production 2 | https://maintenance-ops.dlez.cloud | Backup (Cloudflare) |
| Local Dev | http://localhost:3001 | Testing |

---

## 📚 Full Documentation

**For detailed setup:**
- [SETUP_PUBLIC_DOMAINS.md](SETUP_PUBLIC_DOMAINS.md) - Complete guide với SSL, security, troubleshooting

**For deployment:**
- [DEPLOY_ALL_FIXES.md](DEPLOY_ALL_FIXES.md) - All fixes deployment
- [README_FIXES.md](README_FIXES.md) - Overview of all fixes

---

**Last updated:** 2026-02-12  
**Status:** ✅ Ready to deploy
