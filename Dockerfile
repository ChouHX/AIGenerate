# Stage 1: Build frontend assets
FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY server ./server

RUN npm run typecheck && npm run build

# Stage 2: Production runtime with Pillow for poster JPEG compression
FROM node:22-slim AS runner

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pil ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm install -g tsx

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server ./server

RUN mkdir -p /app/data

ENV NODE_ENV=production
ENV PORT=3006

VOLUME ["/app/data"]
EXPOSE 3006

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3006/api/health || exit 1

CMD ["tsx", "server/index.ts"]
