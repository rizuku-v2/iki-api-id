# IkiApi Self-Hosted REST API (zero-dependency, Node.js 26)
FROM node:26-alpine

WORKDIR /app

COPY package.json LICENSE.md ./
COPY src/ ./src/

# Jalan sebagai non-root: server hanya baca dist/ (volume) + serve HTTP, tak perlu tulis.
USER node

# dist/ di-mount sebagai volume (hasil `npm run build:all`), bukan di-copy ke image.
VOLUME ["/app/dist"]
EXPOSE 8787

ENV IKI_API_HOST=0.0.0.0
ENV IKI_API_PORT=8787
ENV NODE_ENV=production

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/v1/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "src/cli/index.js", "serve", "--host", "0.0.0.0", "--port", "8787"]
