# Stage 1: Frontend Builder
FROM repo.maybank.co.id/docker-proxy/library/node@sha256:12f54cafa58d0e96554ae05871e29663ff7241836377dc9a7916449b8adb062c AS frontend-builder

# Configure approved corporate CA before repository access.
RUN --mount=type=secret,id=zscaler-ca \
    mkdir -p /usr/local/share/ca-certificates && \
    test -s /run/secrets/zscaler-ca && \
    cp /run/secrets/zscaler-ca \
        /usr/local/share/ca-certificates/zscaler-root-ca.crt && \
    chmod 644 /usr/local/share/ca-certificates/zscaler-root-ca.crt && \
    if command -v update-ca-certificates >/dev/null 2>&1; then \
        update-ca-certificates; \
    else \
        test -s /etc/ssl/certs/ca-certificates.crt && \
        printf '\n' >> /etc/ssl/certs/ca-certificates.crt && \
        cat /usr/local/share/ca-certificates/zscaler-root-ca.crt \
            >> /etc/ssl/certs/ca-certificates.crt; \
    fi && \
    apk add --no-cache ca-certificates && \
    update-ca-certificates && \
    apk upgrade --no-cache && \
    update-ca-certificates

ENV NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/zscaler-root-ca.crt
ENV NEXT_TELEMETRY_DISABLED=1

WORKDIR /build/frontend

COPY package.json package-lock.json ./

RUN npm ci --include=optional

COPY . .

RUN npm run build


# Stage 2: Node Runtime
FROM repo.maybank.co.id/docker-proxy/library/node@sha256:12f54cafa58d0e96554ae05871e29663ff7241836377dc9a7916449b8adb062c AS node-runtime


# Stage 3: Application Runtime
FROM repo.maybank.co.id/docker-proxy/library/python@sha256:a61cbd76a882645de7f91423329fe43a67eed60d7da24f9e5331414bb3618b20

ARG PIP_INDEX_URL=https://repo.maybank.co.id/repository/pypi-proxy/simple/

# Configure corporate CA and upgrade Alpine runtime packages.
RUN --mount=type=secret,id=zscaler-ca \
    mkdir -p /usr/local/share/ca-certificates && \
    test -s /run/secrets/zscaler-ca && \
    cp /run/secrets/zscaler-ca \
        /usr/local/share/ca-certificates/zscaler-root-ca.crt && \
    chmod 644 /usr/local/share/ca-certificates/zscaler-root-ca.crt && \
    if command -v update-ca-certificates >/dev/null 2>&1; then \
        update-ca-certificates; \
    else \
        test -s /etc/ssl/certs/ca-certificates.crt && \
        printf '\n' >> /etc/ssl/certs/ca-certificates.crt && \
        cat /usr/local/share/ca-certificates/zscaler-root-ca.crt \
            >> /etc/ssl/certs/ca-certificates.crt; \
    fi && \
    apk add --no-cache ca-certificates && \
    update-ca-certificates && \
    apk upgrade --no-cache && \
    apk add --no-cache \
        libstdc++ \
        libatomic \
        tzdata && \
    update-ca-certificates

ENV NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/zscaler-root-ca.crt

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node

# Process Supervisor
RUN --mount=type=secret,id=nexus-netrc,target=/root/.netrc \
    --mount=type=secret,id=nexus-ca \
    pip install \
        --index-url "${PIP_INDEX_URL}" \
        --cert /run/secrets/nexus-ca \
        --no-cache-dir \
        --no-input \
        --disable-pip-version-check \
        --prefer-binary \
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
        --prefer-binary \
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

# Alpine non-root runtime user
RUN chmod +x /app/entrypoint.sh && \
    mkdir -p /data /var/log && \
    addgroup -g 1001 faraday && \
    adduser -D -u 1001 -G faraday \
        -h /home/faraday -s /bin/sh faraday && \
    chown -R faraday:faraday /app /var/log /data

ENV HOME=/home/faraday

VOLUME ["/data"]

USER faraday

# Validate application runtime and native dependencies.
RUN node --version && \
    python --version && \
    supervisord --version && \
    python -m pip check && \
    test -f /app/frontend/server.js && \
    node -e "require('next')" && \
    python -c "import fastapi, sqlalchemy, psycopg, bcrypt, jwt, ldap3, pydantic, ssl, sqlite3; print('Python dependencies: OK')" && \
    python -c "from zoneinfo import ZoneInfo; print(ZoneInfo('Asia/Jakarta'))" && \
    python -c "from io import BytesIO; from reportlab.pdfgen.canvas import Canvas; output=BytesIO(); pdf=Canvas(output); pdf.drawString(40,800,'Vulnera PDF test'); pdf.save(); assert output.getvalue().startswith(b'%PDF'); print('PDF rendering: OK')" && \
    python -c "import bcrypt; value=b'build-smoke-test'; assert bcrypt.checkpw(value,bcrypt.hashpw(value,bcrypt.gensalt())); print('bcrypt: OK')"

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
    CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:3000/api/health', timeout=5).status == 200 else 1)"]

ENTRYPOINT ["/app/entrypoint.sh"]
