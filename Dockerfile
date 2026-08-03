FROM node:24-bookworm-slim AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS world-builder

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --chown=node:node src/ ./src/
COPY --chown=node:node scripts/build-world.js ./scripts/build-world.js
COPY --chown=node:node scripts/validate-data-sources.js ./scripts/validate-data-sources.js
COPY --chown=node:node scripts/run-foundry-job.js ./scripts/run-foundry-job.js
COPY --chown=node:node data/foundry/ ./data/foundry/
COPY --chown=node:node data/world/ ./data/world/
RUN mkdir -p /app/data/generated && chown node:node /app/data/generated

USER node
CMD ["node", "scripts/build-world.js"]

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app

COPY --from=build /app/dist/package.json /app/dist/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build --chown=node:node /app/dist/ ./

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "src/server/server.mjs"]
