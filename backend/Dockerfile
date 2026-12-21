FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json ./
COPY firebase-applet-config.json ./
COPY src/utils ./src/utils
COPY src/types ./src/types
COPY backend/*.ts ./backend/

RUN npm run backend:build && \
  node -e 'const fs=require("node:fs"); const raw=JSON.parse(fs.readFileSync("firebase-applet-config.json","utf8")); if(!raw.projectId||!raw.firestoreDatabaseId){throw new Error("Missing projectId or firestoreDatabaseId");} fs.writeFileSync("/app/sanitized-firebase-config.json", JSON.stringify({projectId:raw.projectId,firestoreDatabaseId:raw.firestoreDatabaseId},null,2)+"\n");'

FROM node:22-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder --chown=node:node /app/sanitized-firebase-config.json ./firebase-applet-config.json
COPY --from=builder --chown=node:node /app/dist-backend ./dist-backend

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist-backend/index.mjs"]