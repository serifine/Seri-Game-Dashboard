# Small, pinned Bun image on Alpine. The app has no npm dependencies,
# so there is no install step: we just copy the source in.
FROM oven/bun:1.3.5-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public

# Files keep their permissions from your disk when copied in. If they were
# owner-only (600), the unprivileged "bun" user couldn't read them (EACCES).
# Make everything readable, but owned by root so the app can't modify itself.
RUN chown -R root:root /app && chmod -R a+rX,go-w /app

ENV NODE_ENV=production \
    PORT=9550 \
    TUNNEL_PORT=9551

USER bun

EXPOSE 9550 9551

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD bun -e "const r = await fetch('http://127.0.0.1:' + (process.env.PORT ?? 9550) + '/healthz'); process.exit(r.ok ? 0 : 1)"

CMD ["bun", "src/server.ts"]
