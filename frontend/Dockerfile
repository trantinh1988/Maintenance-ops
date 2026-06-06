# Dùng node:18-slim (Debian) thay vì alpine — tránh SIGTRAP/OOM khi vite build trong Docker Desktop
FROM node:18-slim AS builder

WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Giới hạn heap hợp lý với Docker Desktop (mặc định thường chỉ 2GB RAM)
ENV CI=true \
    NODE_OPTIONS="--max-old-space-size=2048"

# Install ALL dependencies (including dev deps needed for build)
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

# Copy application code
COPY . .

# Build for production (esbuild native binary ổn định hơn trên Debian/glibc)
RUN npm run build

# Production stage - serve with nginx
FROM nginx:alpine

# Copy built files from builder
COPY --from=builder /app/dist /usr/share/nginx/html

# Copy nginx config
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Create healthcheck endpoint
RUN echo "OK" > /usr/share/nginx/html/healthcheck.html

# Expose port
EXPOSE 80

# Healthcheck (dùng file check — nginx:alpine không có wget/curl mặc định)
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=3 \
  CMD test -f /usr/share/nginx/html/healthcheck.html && test -f /usr/share/nginx/html/index.html

CMD ["nginx", "-g", "daemon off;"]
