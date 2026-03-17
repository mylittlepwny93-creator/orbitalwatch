# OrbitalWatch

Commercial-grade satellite intelligence MVP focused on fast global imagery browsing.

## Stack
- Frontend: Next.js, TypeScript, Tailwind, MapLibre GL JS
- Backend: Fastify, Node.js
- Caching: Redis with in-memory fallback
- Infra target: Cloudflare + Vercel/Fly.io

## Run locally
```bash
cp .env.example .env
npm install
npm run dev
```

- Frontend: http://localhost:3000
- Backend: http://localhost:8787

## Live ships via AISStream
- Set `AISSTREAM_API_KEY` in `.env` to enable the real ship stream.
- Backend keeps a WebSocket connection to AISStream and serves normalized vessel snapshots through the existing `/api/activity/ships` route.
- Frontend ship clustering/toggles stay unchanged.

## MVP scope
- Interactive world map
- Switchable satellite layers
- Time slider/dropdown for recent imagery
- Search by place name
- Tile proxy + cache
- Docs for premium provider expansion

## Not in v1
- Full historical catalog browsing
- Auth/billing
- Production-grade AI event detection
- Guaranteed commercial data SLAs without premium provider contracts

## Deployment
See `docs/architecture.md` and `.env.example`.
