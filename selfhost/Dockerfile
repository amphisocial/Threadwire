# Threadwire private install image: Docs, Delivery Intelligence and Workforce
# Management in one container, behind the license gateway on port 8080.
#
# Build from the repo root (the release workflow does this):
#   docker build -f selfhost/Dockerfile \
#     --build-arg TW_LICENSE_PUBLIC_KEY=<Threadwire's license public key> \
#     --build-arg TW_VERSION=2027.01.0 -t threadwire-private:2027.01.0 .
#
# What goes in: built and minified front ends (no source maps), the gateway and
# Docs API bundled and minified, and the Python API as compiled bytecode only.
# No source code, tests, notes or git history.

ARG NODE_IMAGE=node:22-bookworm-slim
ARG PYTHON_IMAGE=python:3.12-slim-bookworm

# ---------- front ends and Node bundles ----------
FROM ${NODE_IMAGE} AS web
WORKDIR /src
COPY package.json ./
COPY apps ./apps
COPY selfhost ./selfhost
# esbuild comes with Vite, so the bundle step needs nothing extra.
RUN npm install --no-audit --no-fund
# Each product is built on its own. Vite makes no source maps unless asked, and any that appear are removed.
RUN for a in doc delivery workforce; do npm run build -w "@threadwire/$a" || exit 1; done \
 && mkdir -p /out/web \
 && for a in doc delivery workforce; do cp -r "apps/$a/dist" "/out/web/$a"; done \
 && find /out/web -name '*.map' -delete
ARG TW_LICENSE_PUBLIC_KEY=""
ARG TW_VERSION=dev
ARG TW_ALLOW_NO_LICENSE_KEY=""
RUN TW_LICENSE_PUBLIC_KEY="$TW_LICENSE_PUBLIC_KEY" TW_VERSION="$TW_VERSION" TW_ALLOW_NO_LICENSE_KEY="$TW_ALLOW_NO_LICENSE_KEY" \
    node selfhost/build/bundle.mjs /out

# ---------- Python API, compiled ----------
FROM ${PYTHON_IMAGE} AS api
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir --prefix=/install -r requirements.txt
COPY backend/app ./app
# Keep only compiled bytecode; drop sources, old copies and stray front-end files.
RUN find app -name '*.bak*' -delete -o -name '__pycache__' -prune -exec rm -rf {} + \
 && rm -f app/*.jsx \
 && python -m compileall -q -b -j 0 app \
 && find app -name '*.py' -delete

# ---------- runtime ----------
FROM ${PYTHON_IMAGE}
ARG TW_VERSION=dev
LABEL org.opencontainers.image.title="Threadwire private install" org.opencontainers.image.version="${TW_VERSION}" org.opencontainers.image.vendor="Threadwire"
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 NODE_ENV=production PORT=8080 TW_APP_ROOT=/app TW_DATA_DIR=/data TW_VERSION=${TW_VERSION}
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client ca-certificates curl tini \
 && mkdir -p /app/certs \
 && curl -fsSL -o /app/certs/rds-global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
 && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
COPY --from=web /usr/local/bin/node /usr/local/bin/node
COPY --from=api /install /usr/local
COPY --from=api /app/backend /app/backend
COPY --from=web /out/web /app/web
COPY --from=web /out/gateway.js /app/gateway.js
COPY --from=web /out/docs /app/docs
COPY db/schema.sql /app/db/schema.sql
COPY db/migrations /app/db/migrations
RUN useradd --system --uid 10001 --home-dir /data threadwire \
 && mkdir -p /data && chown threadwire /data && chmod 700 /data
USER threadwire
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:8080/healthz',r=>process.exit(r.statusCode<500?0:1)).on('error',()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "/app/gateway.js"]
