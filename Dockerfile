# The API as a container, for Dokploy (docs/runbooks/dokploy-deploy.md). The same image runs development and
# production; only the environment differs.
FROM node:24-alpine AS build
RUN npm install --global pnpm@12.15.0
WORKDIR /app
# `prisma generate` (postinstall) reads prisma.config.ts, which wants a DATABASE_URL; this one is never connected to.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build && pnpm prune --prod

FROM node:24-alpine AS runtime
# The Prisma schema engine (migrate deploy) links against OpenSSL. ffmpeg encodes voice notes (BC-070).
RUN apk add --no-cache openssl ffmpeg
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json prisma.config.ts ./
COPY prisma ./prisma
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Migrations run before the server starts, so a failed one stops the deploy with its error in the log
# instead of leaving a server that talks to the wrong schema. One instance only: two would race on it.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && node dist/main"]
