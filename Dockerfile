# Three images: `app` runs the API, sync, worker and migrations; `web` is Caddy with the built files; `browser` runs shared pages in a Chromium.
FROM node:24-slim AS base
RUN npm i -g pnpm@11.9.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/board/package.json packages/board/
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/sync/package.json apps/sync/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY apps/browser/package.json apps/browser/

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @mirro/web build

FROM caddy:2-alpine AS web
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv/web
COPY landing /srv/landing

FROM base AS app
ENV NODE_ENV=production
# postgres, yjs and the shared packages are declared at the root for db/ and tests/, so the root's list is installed too
RUN pnpm install --frozen-lockfile --filter '!@mirro/web' && pnpm store prune
COPY packages packages
COPY db db
COPY apps/api apps/api
COPY apps/sync apps/sync
COPY apps/worker apps/worker
USER node

# From base, and the code last: a change to the code does not download Chromium again.
FROM base AS browser
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/browsers BROWSER_CHANNEL=chromium
RUN pnpm install --frozen-lockfile --filter '@mirro/browser...' && pnpm store prune
RUN node apps/browser/node_modules/playwright-core/cli.js install --with-deps --no-shell chromium && rm -rf /var/lib/apt/lists/*
COPY packages packages
COPY apps/browser apps/browser
USER node
