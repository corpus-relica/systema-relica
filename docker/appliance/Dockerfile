# syntax=docker/dockerfile:1.7
# =============================================================================
# Relica appliance (#1409): the release artifact, run the way the droplets run
# =============================================================================
# One container holds every service under pm2 plus nginx, laid out like a
# droplet (/opt/systema-relica/current, shared/nous-venv), so the ecosystem
# file, the nginx root and Prism's seed paths work unchanged. Postgres and
# Redis are separate containers (docker/appliance/compose.yml).
#
# Build it with docker/appliance/appliance.sh, which feeds `git archive <ref>`
# as the context: only tracked files, so no .env, node_modules or dist can
# reach the build. That matters: the viewfinder build bakes the whole build
# environment into its bundle (vite.config.ts `define: {"process.env": …}`).
#
#   docker build -f docker/appliance/Dockerfile \
#     --build-arg RELEASE_SHA=abc1234 \
#     --build-arg RELEASE_ORIGIN=http://localhost:8204 -

# -----------------------------------------------------------------------------
# Manifests only: lets the dependency install below stay cached until a
# package.json or yarn.lock changes
# -----------------------------------------------------------------------------
FROM node:22-bookworm AS manifests
WORKDIR /src
COPY package.json yarn.lock ./
COPY packages packages
RUN find packages -type f ! -name package.json -delete \
 && find packages -mindepth 1 -type d -empty -delete

# -----------------------------------------------------------------------------
# Build: the same script CI runs (scripts/ci/build-release.sh)
# -----------------------------------------------------------------------------
FROM node:22-bookworm AS build
RUN apt-get update \
 && apt-get install -y --no-install-recommends rsync \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src

COPY --from=manifests /src ./
RUN --mount=type=cache,target=/usr/local/share/.cache/yarn \
    yarn install --frozen-lockfile --network-timeout 600000

COPY . .
ARG RELEASE_SHA
ARG RELEASE_ORIGIN
# The viewfinder build needs more than Node's default heap on a small VM.
RUN --mount=type=cache,target=/usr/local/share/.cache/yarn \
    test -n "$RELEASE_SHA" && test -n "$RELEASE_ORIGIN" \
 && NODE_OPTIONS=--max-old-space-size=4096 \
    RELEASE_SHA="$RELEASE_SHA" RELEASE_ORIGIN="$RELEASE_ORIGIN" \
    RELEASE_DIR=/release TARBALL=/tmp/release.tar.gz \
    ./scripts/ci/build-release.sh \
 && rm /tmp/release.tar.gz

# -----------------------------------------------------------------------------
# Runtime
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      nginx python3 python3-venv curl tini ca-certificates postgresql-client \
 && rm -rf /var/lib/apt/lists/* \
 && rm -f /etc/nginx/sites-enabled/default \
 # Errors to stderr (pm2 passes them to the container log); no access log.
 # Not symlinks to /dev/std*: under pm2 those are sockets nginx can't open.
 && sed -i -e 's|^\(\s*\)access_log .*|\1access_log off;|' \
           -e 's|^\(\s*\)error_log .*|\1error_log stderr;|' /etc/nginx/nginx.conf \
 && npm install -g pm2@6.0.14 \
 && npm cache clean --force

ENV DEPLOY_ROOT=/opt/systema-relica
ENV NOUS_PYTHON=/opt/systema-relica/shared/nous-venv/bin/python

# NOUS's venv in its own layer: rebuilt only when requirements.txt changes.
COPY packages_py/nous/requirements.txt /tmp/nous-requirements.txt
RUN --mount=type=cache,target=/root/.cache/pip \
    python3 -m venv /opt/systema-relica/shared/nous-venv \
 && /opt/systema-relica/shared/nous-venv/bin/pip install -r /tmp/nous-requirements.txt \
 && rm /tmp/nous-requirements.txt

COPY --from=build /release /opt/systema-relica/current
RUN mkdir -p /opt/systema-relica/current/seed_csv

# Schema, migrations and the check queries of THIS build's ref, for
# docker/appliance/migrate.sh (the release tarball carries none of them).
COPY db /opt/systema-relica/db
COPY docs/dev/fact-names.check.sql \
     docs/dev/information-individuals.check.sql \
     docs/dev/modelling-expressions.check.sql \
     docs/dev/text-uid-schema.check.sql \
     /opt/systema-relica/db/checks/
COPY docker/appliance/migrate.sh /opt/systema-relica/bin/migrate.sh

COPY docker/appliance/render-nginx.sh /tmp/render-nginx.sh
RUN /tmp/render-nginx.sh /opt/systema-relica/current/config/nginx/systema-relica.conf \
      /etc/nginx/conf.d/relica.conf \
 && rm /tmp/render-nginx.sh \
 && nginx -t

COPY docker/appliance/ecosystem.appliance.config.js /opt/systema-relica/current/

ARG RELEASE_SHA
LABEL org.opencontainers.image.revision="$RELEASE_SHA"
ENV RELEASE_SHA="$RELEASE_SHA"

WORKDIR /opt/systema-relica/current
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD curl -fsS http://127.0.0.1/health > /dev/null || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["pm2-runtime", "ecosystem.appliance.config.js"]
