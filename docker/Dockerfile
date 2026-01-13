# 构建阶段 - 前端
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 构建阶段 - 后端
FROM node:20-alpine AS backend-builder
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend/ ./
RUN npm run build

# 运行阶段
FROM node:20-alpine AS runner
WORKDIR /app

# 安装生产依赖
COPY backend/package*.json ./
RUN npm ci --production && \
    npm cache clean --force

# 复制构建产物
COPY --from=backend-builder /app/backend/dist ./dist
COPY --from=frontend-builder /app/frontend/dist ./public

# 数据目录
RUN mkdir -p /app/data
VOLUME /app/data

# 环境变量
ENV NODE_ENV=production
ENV DATABASE_URL=/app/data/data.db
ENV PORT=3000

# 非 root 用户运行
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001 && \
    chown -R nodejs:nodejs /app
USER nodejs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1

CMD ["node", "dist/adapters/node/index.js"]
