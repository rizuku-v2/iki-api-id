# IkiApi Self-Hosted REST API (zero-dependency, Node.js 26)
# Base image dipin digest (tag saja bisa digeser): Dependabot docker memutakhirkan pin ini.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33

WORKDIR /app

COPY package.json LICENSE.md ./
COPY src/ ./src/

# Jalan sebagai non-root: server hanya baca dist/ (volume) + serve HTTP, tak perlu tulis.
# Logger hanya ke stdout/stderr dan /v1/health ada, jadi HEALTHCHECK lolos walau IKI_API_KEY diset.
USER node

# dist/ di-mount sebagai volume (hasil `npm run build:all`), bukan di-copy ke image.
VOLUME ["/app/dist"]
# EXPOSE dokumentatif (port aktual ikut IKI_API_PORT): publish eksplisit via -p.
EXPOSE 8787

ENV IKI_API_HOST=0.0.0.0
ENV IKI_API_PORT=8787
ENV NODE_ENV=production

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.IKI_API_PORT||'8787')+'/v1/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

# Tanpa --port: flag CLI mengalahkan env, jadi pin 8787 di sini membuat -e IKI_API_PORT diabaikan.
# --host tetap eksplisit (bawaan kode 127.0.0.1 salah untuk kontainer).
CMD ["node", "src/cli/index.js", "serve", "--host", "0.0.0.0"]
