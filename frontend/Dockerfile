# The TanStack Start server, modeled on pesquisa-relacionamentos. The image
# only carries the build's `.output/`, and the `docker build` context is it:
# nitro already bundles into `.output/server/` what the server imports, and
# there is no `pnpm install` in here.
#
# The deploy builds it on GitHub Actions for linux/amd64 and pushes it to
# ghcr.io/ygorperez/filmes-app:sha-<sha> (`.github/workflows/deploy.yml`);
# the VPS only pulls it (`scripts/vps.ts`). The static assets Nginx serves
# come out of its `/app/public`. To build and run it here:
#
#   pnpm build
#   docker build -f frontend/Dockerfile -t filmes-app frontend/.output
#   docker run --rm -p 127.0.0.1:4391:3000 filmes-app
FROM node:24-alpine

# The engine commits each write to filmes-dados and pushes it over ssh with
# the deploy key (ADR 0005, `packages/engine/src/data/DataWriter.ts`).
RUN apk add --no-cache git openssh-client

# `FILMES_CONFIG`: the engine's config, in English, that `pnpm build`
# bundles (`scripts/bundle-config.ts`). `FILMES_CACHE`: the sources' cache
# outlives every database version, so it sits in the volume, not in `db/`
# (whose retention deletes all but two versions). The rest of the engine's
# paths come from `/opt/filmes/app.env` and the swap
# (`scripts/deploy-plan.ts`).
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    TZ=America/Sao_Paulo \
    FILMES_CONFIG=/app/config \
    FILMES_CACHE=/data/cache.sqlite \
    FILMES_REPORTS_DB=/data/reports.sqlite \
    FILMES_SPEED_DB=/data/speed.sqlite \
    FILMES_PLAYBACK_STAGES=/data/playback-stages.sqlite \
    FILMES_FILE_TRACKS=/data/file-tracks.sqlite \
    FILMES_PUBLICATIONS=/data/publications.sqlite \
    FILMES_CHECK_ENTRIES=/data/check-entries.sqlite \
    FILMES_SOURCE_MAPS=/data/source-maps

WORKDIR /app

# `--link`: the layer does not depend on the ones below, and a deploy that
# only changes the code does not download the Node image again.
# `server/admin-worker.mjs` is the admin worker `evaluate` runs in (#1032,
# `vite.worker.config.ts`), beside the server's entry.
COPY --link server ./server
COPY --link public ./public
COPY --link nitro.json ./
COPY --link config ./config
# `data:import`, `data:export` and `data:nightly` with the engine in one file
# (`vite.ops.config.ts`): the cutover to users.sqlite runs them here, in a
# container of this image (`scripts/deploy-plan.ts`, #483).
COPY --link ops ./ops

# UID 1000, the owner of the `/opt/filmes/data` volume the deploy mounts at
# `/data` (`scripts/deploy-plan.ts`).
USER node

# Documents the default. `docker run`'s `-p` picks the outside port, the one
# of the pair Nginx is not using (`scripts/vps.ts`).
EXPOSE 3000

# A hash of the engine's source, config and dependencies (`deploy.yml`): what
# the engine keeps across a restart or a deploy is kept under it, so it never
# reads what other code computed
# (`packages/engine/src/runtime/RestartStore.ts`, #1800).
ARG FILMES_ENGINE_CODE
ENV FILMES_ENGINE_CODE=${FILMES_ENGINE_CODE}
# The same for the seed rankings alone (`scripts/ranking-code.ts`, #3429).
ARG FILMES_RANKING_CODE
ENV FILMES_RANKING_CODE=${FILMES_RANKING_CODE}

# Each request goes to stdout as `GET /path 200 12ms`, without the query
# (`src/platform/request-log.ts`), and that is what `docker logs` shows.
CMD ["node", "server/index.mjs"]
