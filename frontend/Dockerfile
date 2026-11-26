# Dùng node:18-slim (Debian) thay vì alpine — tránh SIGTRAP/OOM khi vite build trong Docker Desktop
# VPS timeout Docker Hub: dùng scripts/deploy-vps.sh (build trên host) thay vì docker build.
# ARG trước FROM đầu tiên — dùng được trong mọi lệnh FROM (build-arg từ docker-compose nếu cần mirror).
ARG NODE_IMAGE=node:18-slim
ARG NGINX_IMAGE=nginx:alpine

FROM ${NODE_IMAGE} AS builder

WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Heap Node vừa phải — Docker Desktop thường ~2GB RAM cho build.
# Peak thực tế = V8 heap + esbuild native; để 2048 dễ SIGTRAP (exit 133).
# CI/VITE_LOW_MEM bật trong vite.config để giảm parallel file ops.
ENV CI=true \
    VITE_LOW_MEM=1 \
    NODE_OPTIONS="--max-old-space-size=1024" \
    # Giảm threadpool / UV concurrency khi máy ảo thiếu RAM
    UV_THREADPOOL_SIZE=2

# Install ALL dependencies (including dev deps needed for build)
# npm install — tránh npm ci fail khi lock file chưa sync trên VPS (xlsx-js-style…)
RUN npm install

# Copy application code
COPY . .

# Build for production — 2 lần retry với heap giảm dần nếu SIGTRAP/OOM thoáng qua
RUN npm run build \
 || (echo "vite build failed (exit $?) — retry heap=768..." \
     && export NODE_OPTIONS="--max-old-space-size=768" \
     && npm run build) \
 || (echo "vite build failed again (exit $?) — retry heap=512 + no report..." \
     && export NODE_OPTIONS="--max-old-space-size=512" \
     && npm run build)

# Production stage - serve with nginx
FROM ${NGINX_IMAGE}

# Copy built files from builder
COPY --from=builder /app/dist /usr/share/nginx/html
# Trang thiệp mời công khai — bản build riêng, phục vụ ở cổng 8081 (tên miền thiepmoi.…)
COPY --from=builder /app/dist-invite /usr/share/nginx/invite

# Copy nginx config
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Create healthcheck endpoint
RUN echo "OK" > /usr/share/nginx/html/healthcheck.html

# Expose port
EXPOSE 80 8081

# Healthcheck (dùng file check — nginx:alpine không có wget/curl mặc định)
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=3 \
  CMD test -f /usr/share/nginx/html/healthcheck.html && test -f /usr/share/nginx/html/index.html && test -f /usr/share/nginx/invite/index.html

CMD ["nginx", "-g", "daemon off;"]
