# ====================================================================
#  抓取服务 Docker 镜像 (for Render / CloudBase Run 等容器平台)
#  基于 Playwright 官方镜像 (内置 Chromium + 系统库, 开箱即用)
#  镜像大小: 约 1.2GB (免费层 1.5GB 限额内)
# ====================================================================
FROM mcr.microsoft.com/playwright:v1.49.0-jammy

# 容器内 Node ≥20 (Playwright 镜像自带)
WORKDIR /app

# 先装依赖 (利用 Docker 缓存)
COPY package.json ./
RUN npm install --omit=optional --no-audit --no-fund

# 复制代码
COPY . .

# 容器环境变量 (Render 会覆盖 PORT)
ENV NODE_ENV=production
ENV PORT=10000
ENV HOST=0.0.0.0

# 暴露端口
EXPOSE 10000

# 健康检查 (Render 用这个判活)
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:10000/api/health || exit 1

# 启动
CMD ["node", "server.js"]
