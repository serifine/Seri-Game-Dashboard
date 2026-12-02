# Two stages: build everything, then copy only the built files into a small
# runtime image. The final image has no node_modules and no source code.

# ---- build -------------------------------------------------------------------
# The output is plain JavaScript, so build once on the machine running the
# build (fast) rather than once per target platform under emulation.
FROM --platform=$BUILDPLATFORM oven/bun:1.3.14-alpine AS build
WORKDIR /src

# Dependencies first, so this layer is reused until package.json or bun.lock change.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY tsconfig.json vite.config.ts ./
COPY shared ./shared
COPY server ./server
COPY client ./client
# Type-check, then build:
#   dist/client  the browser files (Vite)
#   dist/ssr     the Vue app for server-side rendering, with Vue bundled in (Vite)
#   dist/server  the NestJS server, with every dependency bundled in (bun build)
RUN bun run typecheck && bun run build

# ---- runtime -----------------------------------------------------------------
FROM oven/bun:1.3.14-alpine
WORKDIR /app

# Owned by root and only readable by the app, so it can't modify itself.
COPY --from=build --chown=root:root --chmod=a+rX,go-w /src/dist ./dist

ENV NODE_ENV=production \
    PORT=9550

USER bun

EXPOSE 9550

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD bun -e "const r = await fetch('http://127.0.0.1:' + (process.env.PORT ?? 9550) + '/healthz'); process.exit(r.ok ? 0 : 1)"

CMD ["bun", "dist/server/main.js"]
