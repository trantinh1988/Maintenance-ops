FROM node:20-bullseye-slim AS builder

WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Memory tuning for Node/V8 in Docker (keeps the build stable under limits)
ENV NODE_OPTIONS="--max-old-space-size=2048"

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

# Healthcheck
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://localhost/healthcheck.html || exit 1

CMD ["nginx", "-g", "daemon off;"]
