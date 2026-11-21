# Effixia POS — image produksi (Railway / Render / Fly.io / VPS)
FROM node:22.13.1-alpine
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data TRUST_PROXY=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js ./
COPY lib ./lib
COPY scripts ./scripts
COPY public ./public
# Volume platform cloud biasanya dipasang milik root, jadi proses berjalan sebagai root di dalam container
RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:${PORT}/healthz >/dev/null || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
