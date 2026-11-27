FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Install Python 3 runtime required by CodeTrace tracer and AST complexity analyzer
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 \
  && rm -rf /var/lib/apt/lists/*

COPY package.json bun.lock* package-lock.json* ./
RUN npm install --no-audit --no-fund

COPY . .

ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN npm run build && npm prune --omit=dev


FROM node:22-bookworm-slim AS runner

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PYTHON_BIN=/usr/bin/python3
ENV EXEC_TIMEOUT_MS=6000

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/python_tracer ./python_tracer

USER node

EXPOSE 8080

CMD ["sh", "-c", "APP_PORT=${PORT:-8080} node server.ts"]
