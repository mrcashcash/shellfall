# Local development image. Not for production: the game deploys to Cloudflare with `npm run deploy`.
# Debian-based (not Alpine) because wrangler's local runtime, workerd, needs glibc.
FROM node:26-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ENV WRANGLER_SEND_METRICS=false
EXPOSE 8787

# Same as `npm run dev`, but wrangler listens on all interfaces so the host can reach it.
CMD ["sh", "-c", "npx vite build && npx concurrently -k -n client,server \"WATCH_POLL=1 vite build --watch\" \"wrangler dev --port 8787 --ip 0.0.0.0\""]
