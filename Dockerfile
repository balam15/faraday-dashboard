# Stage 1: Frontend Builder
FROM node:22-alpine AS frontend-builder

WORKDIR /build/frontend

COPY package.json package-lock.json ./
RUN npm ci --frozen-lockfile

COPY . .

ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build


# Stage 2: Node Runtime
FROM node:22-trixie-slim AS node-runtime


# Stage 3: Application Runtime
FROM python:3.12-slim

ARG PIP_INDEX_URL=https://repo.maybank.co.id/repository/pypi-proxy/simple/

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node

RUN --mount=type=secret,id=nexus-netrc,target=/root/.netrc \
    --mount=type=secret,id=nexus-ca \
    pip install \
        --index-url "${PIP_INDEX_URL}" \
        --cert /run/secrets/nexus-ca \
        --no-cache-dir \
        --no-input \
        --disable-pip-version-check \
        supervisor==4.2.5 'setuptools<81' \
    && ln -sf /usr/local/bin/supervisord /usr/bin/supervisord


# Python Backend
WORKDIR /app/backend

COPY backend/requirements.txt .

RUN --mount=type=secret,id=nexus-netrc,target=/root/.netrc \
    --mount=type=secret,id=nexus-ca \
    pip install \
        --index-url "${PIP_INDEX_URL}" \
        --cert /run/secrets/nexus-ca \
        --no-cache-dir \
        --no-input \
        --disable-pip-version-check \
        -r requirements.txt

COPY backend/ .


# Next.js Frontend
WORKDIR /app/frontend

COPY --from=frontend-builder /build/frontend/.next/standalone/ ./
COPY --from=frontend-builder /build/frontend/.next/static ./.next/static
COPY --from=frontend-builder /build/frontend/public ./public


# Application Configuration
COPY supervisord.conf /app/supervisord.conf
COPY entrypoint.sh /app/entrypoint.sh

RUN chmod +x /app/entrypoint.sh

RUN mkdir -p /data /var/log

VOLUME ["/data"]

RUN groupadd --gid 1001 faraday && \
    useradd --uid 1001 --gid 1001 --no-create-home faraday && \
    chown -R faraday:faraday /app /var/log

USER root

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://localhost:3000/api/health', timeout=5).status == 200 else 1)" || exit 1

ENTRYPOINT ["/app/entrypoint.sh"]