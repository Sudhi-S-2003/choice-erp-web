# syntax=docker/dockerfile:1
#
# Choice ERP web app (real mode), for Kubernetes. Three stages, and only the last one ships:
#   build:   as the unprivileged `node` user, installs the locked dependencies and runs the lint, the tests, the type check
#            and the build. An image exists only for code that passes them all.
#   sws:     the official static-web-server image, pinned by version and digest, used only to take its binary.
#   runtime: FROM scratch: that one static binary, the built files and the server's settings. No shell, no package manager,
#            no Node, no source, nothing to patch but the server itself. It runs as a numeric non-root user, needs no
#            writable path (a read-only root file system works), and listens on 8080.
#
# Where the API is differs per environment: the Deployment mounts its own config.json over /srv/web/config.json.

FROM node:22-alpine AS build
WORKDIR /app
RUN chown node:node /app
USER node
ENV CI=true

# Dependencies first, so a change in the code alone reuses this layer
COPY --chown=node:node client/package.json client/package-lock.json ./
RUN --mount=type=cache,target=/home/node/.npm,uid=1000,gid=1000 npm ci --no-audit --no-fund

COPY --chown=node:node client/ ./
# build:real type-checks first. The demo's service worker is not part of real mode. Its sample scans (public/samples,
# under 1 MB) stay: the desks run on practice data in the real app until Phase 2, and the scan desks use them.
RUN npm run lint \
 && npm test \
 && npm run build:real \
 && rm -f dist-real/sw.js


FROM joseluisq/static-web-server:2.44.1@sha256:94618e3d17802265a21926217e6f9e7832b311b6fbf5933684001739fafed06a AS sws


FROM scratch AS runtime
COPY --from=sws /static-web-server /static-web-server
COPY sws.toml /etc/sws.toml
COPY --from=build /app/dist-real /srv/web

# The essentials again, so the server starts right even if /etc/sws.toml cannot be read
ENV SERVER_CONFIG_FILE=/etc/sws.toml \
    SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8080 \
    SERVER_ROOT=/srv/web \
    SERVER_FALLBACK_PAGE=/srv/web/index.html \
    SERVER_HEALTH=true \
    SERVER_DIRECTORY_LISTING=false \
    SERVER_IGNORE_HIDDEN_FILES=true

USER 65532:65532
EXPOSE 8080
STOPSIGNAL SIGQUIT
ENTRYPOINT ["/static-web-server"]
