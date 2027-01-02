# Mtool with Chromium. Mtool accepts requests from this computer only, so
# publish the port on 127.0.0.1 (see compose.yaml).
FROM node:22-bookworm-slim AS ui
WORKDIR /app
COPY README.md ./
COPY contracts ./contracts
COPY src ./src
COPY ui/package.json ui/package-lock.json ./ui/
RUN npm ci --prefix ui --no-audit --no-fund
COPY ui ./ui
RUN npm run build --prefix ui

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium git socat tini ca-certificates fonts-liberation \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN mkdir mtool-output && chown node:node /app mtool-output
# PostgreSQL refuses to run as root.
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=node:node . .
COPY --chown=node:node --from=ui /app/ui/dist ./ui/dist
ENV MTOOL_BROWSER=/usr/bin/chromium
EXPOSE 4317
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s \
  CMD node -e "fetch('http://127.0.0.1:4318/api/project').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["tini", "-g", "--"]
# Mtool listens on loopback inside the container; socat passes the published port to it.
CMD ["sh", "-c", "socat TCP-LISTEN:4317,fork,reuseaddr TCP:127.0.0.1:4318 & exec env MTOOL_PORT=4318 node --disable-warning=ExperimentalWarning src/cli.ts serve"]
