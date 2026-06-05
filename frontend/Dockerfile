FROM node:18-alpine AS builder

WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Tăng memory cho Node (tránh OOM / exit 132 khi npm ci trong Docker)
ENV NODE_OPTIONS="--max-old-space-size=4096"

# Install ALL dependencies (including dev deps needed for build)
# npm ci bắt buộc có package-lock.json; nếu không có thì fallback npm install
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

# Copy application code
COPY . .

RUN chmod +x node_modules/.bin/vite

# Build for production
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
