# syntax=docker/dockerfile:1
#
# Choice ERP web app, for Kubernetes. Three stages, and only the last one ships:
#   build:   as the unprivileged `node` user, installs the locked dependencies and runs the lint, the tests, the type check
#            and the build. An image exists only for code that passes them all.
#   sws:     the official static-web-server image, pinned by version and digest, used only to take its binary.
#   runtime: FROM scratch: that one static binary, the built files and the server's settings. No shell, no package manager,
#            no Node, no source, nothing to patch but the server itself. It runs as a numeric non-root user, needs no
#            writable path (a read-only root file system works), and listens on 8080.
#
# Where the API is differs per environment: the Deployment mounts its own config.json over /srv/web/config.json.

FROM node:26-alpine AS build
WORKDIR /app
RUN chown node:node /app
USER node
ENV CI=true

# Dependencies first, so a change in the code alone reuses this layer. No install scripts: npm 11 skips them unless
# approved, and none is needed (esbuild's only re-checks the platform binary npm already installs; core-js's prints a
# banner), so the build is the same on every machine.
COPY --chown=node:node client/package.json client/package-lock.json ./
RUN --mount=type=cache,target=/home/node/.npm,uid=1000,gid=1000 npm ci --no-audit --no-fund --ignore-scripts

# The version the account menu shows is package.json's (vite.config.ts). The publish workflow passes the tag as APP_VERSION, and
# an image is built only when the two agree; a local build without it says dev here and still shows package.json's version.
ARG APP_VERSION=dev
RUN pkg="$(node -p "require('./package.json').version")" \
 && if [ "$APP_VERSION" != dev ] && [ "$APP_VERSION" != "$pkg" ]; then echo "APP_VERSION $APP_VERSION is not the version in package.json ($pkg)" >&2; exit 1; fi

COPY --chown=node:node client/ ./
# build type-checks first, so an image exists only for code that passes lint, tests, types and the build.
RUN npm run lint \
 && npm test \
 && npm run build


FROM joseluisq/static-web-server:2.44.1@sha256:94618e3d17802265a21926217e6f9e7832b311b6fbf5933684001739fafed06a AS sws


FROM scratch AS runtime
COPY --from=sws /static-web-server /static-web-server
COPY sws.toml /etc/sws.toml
COPY --from=build /app/dist /srv/web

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
