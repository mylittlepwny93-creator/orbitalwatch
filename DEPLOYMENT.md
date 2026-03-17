# OrbitalWatch Deployment

## Recommended setup

- **Frontend:** Vercel
- **Backend API:** Fly.io or Render
- **Domains:**
  - Frontend: `https://orbitalwatch.app`
  - Frontend alt: `https://www.orbitalwatch.app`
  - API: `https://api.orbitalwatch.app`

This keeps the browser app and API separated cleanly and makes `NEXT_PUBLIC_API_BASE_URL` predictable.

---

## Required environment variables

### Frontend (`frontend/.env.example`)

- `NEXT_PUBLIC_API_BASE_URL`
  - Example: `https://api.orbitalwatch.app`

### Backend (`backend/.env.example`)

- `PORT`
  - Example: `8787`
- `ALLOWED_ORIGINS`
  - Comma-separated frontend origins
  - Example: `https://orbitalwatch.app,https://www.orbitalwatch.app`
- `REDIS_URL`
  - Optional but recommended for shared cache across instances
- `AISSTREAM_API_KEY`
  - Required for live ship activity

---

## Frontend deployment on Vercel

### Current readiness

Frontend already has:
- `next.config.ts` with `output: 'standalone'`
- production build support via `npm run build`
- MapLibre CSS imported from `app/globals.css`
- runtime Canvas icons for map symbols, so no SVG image loading issue in MapLibre

### Vercel project settings

Create a Vercel project using the **`frontend/`** directory as the project root.

Recommended settings:
- **Framework preset:** Next.js
- **Root directory:** `frontend`
- **Install command:** `npm install`
- **Build command:** `npm run build`
- **Output:** default Next.js output

### Vercel environment variables

Set:
- `NEXT_PUBLIC_API_BASE_URL=https://api.orbitalwatch.app`

### Notes

- The frontend currently reads `NEXT_PUBLIC_API_BASE_URL` in:
  - `frontend/components/dashboard.tsx`
  - `frontend/components/map-view.tsx`
- If this variable is missing, the app falls back to `http://localhost:8787`, which is fine locally but wrong for production.
- Map assets should load correctly in production because:
  - MapLibre CSS is bundled through Next
  - icons are generated at runtime via Canvas and registered with `map.addImage(...)`
  - raster tiles are fetched from your backend API base URL

---

## Backend deployment on Fly.io

A starter Fly config is included at:
- `backend/fly.toml`

### Deploy steps

From `backend/`:

```bash
fly launch --no-deploy
fly secrets set ALLOWED_ORIGINS=https://orbitalwatch.app,https://www.orbitalwatch.app
fly secrets set REDIS_URL=your-redis-url
fly secrets set AISSTREAM_API_KEY=your-aisstream-key
fly deploy
```

### Notes

- `PORT` is set to `8787` in `fly.toml`
- API binds to `0.0.0.0`
- `trustProxy: true` is enabled for reverse-proxy hosting
- CORS now reads allowed origins from `ALLOWED_ORIGINS`

---

## Backend deployment on Render

A starter Render blueprint is included at:
- `backend/render.yaml`

### Render service settings

- **Root directory:** `backend`
- **Build command:** `npm install && npm run build`
- **Start command:** `npm run start`

Set environment variables in Render:
- `ALLOWED_ORIGINS=https://orbitalwatch.app,https://www.orbitalwatch.app`
- `REDIS_URL=your-redis-url`
- `AISSTREAM_API_KEY=your-aisstream-key`

### Notes

- Render automatically injects `PORT`
- If `REDIS_URL` is omitted, backend falls back to in-memory cache
- in-memory cache works for MVP, but Redis is recommended for public multi-instance deployment

---

## Production backend behavior

Backend production readiness now includes:
- Fastify production entry: `backend/src/server.ts`
- compiled start script: `npm run start` → `node dist/server.js`
- CORS allowlist via `ALLOWED_ORIGINS`
- Redis cache support via `REDIS_URL`
- AIS ship provider auth via `AISSTREAM_API_KEY`
- health endpoint: `/health`

---

## Recommended domain structure

### Recommended

- `orbitalwatch.app` → frontend on Vercel
- `www.orbitalwatch.app` → optional redirect or alias to frontend
- `api.orbitalwatch.app` → backend on Fly.io or Render

### Why this structure works well

- clear separation between UI and API
- simple env setup for the frontend
- straightforward CORS policy
- easier future expansion for dashboards, admin tools, or status pages

---

## Quick deployment checklist

### Frontend
- [ ] Create Vercel project rooted at `frontend/`
- [ ] Set `NEXT_PUBLIC_API_BASE_URL`
- [ ] Point `orbitalwatch.app` to Vercel

### Backend
- [ ] Deploy `backend/` to Fly.io or Render
- [ ] Set `ALLOWED_ORIGINS`
- [ ] Set `AISSTREAM_API_KEY`
- [ ] Set `REDIS_URL` (recommended)
- [ ] Point `api.orbitalwatch.app` to backend service
- [ ] Confirm `/health` responds

### Final verification
- [ ] Frontend loads map tiles from production API
- [ ] Aircraft endpoint works
- [ ] Wildfire endpoint works
- [ ] Ship status endpoint works
- [ ] Browser console shows no CORS failures
