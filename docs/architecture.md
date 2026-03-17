# OrbitalWatch architecture

## Core user job
Let users inspect near-real-time Earth imagery, switch intelligence layers, scrub recent time windows, and prepare for premium OSINT workflows.

## MVP architecture
- **Frontend:** Next.js + TypeScript + Tailwind + MapLibre GL JS for fast client rendering.
- **Backend API gateway:** Fastify proxy for satellite tiles, metadata, and future event feeds.
- **Tile caching:** Redis in production, in-memory fallback for local dev.
- **Imagery providers:** NASA GIBS + FIRMS for no-key MVP; Sentinel Hub / Planet as premium upgrades.
- **Storage:** Stateless MVP, optional object storage later for historical tile snapshots.
- **Infra:** Vercel (frontend) + Fly.io/Cloud Run (backend) + Cloudflare CDN in front of tile proxy.

## Why this architecture
- Low latency via edge/CDN caching of proxied tiles.
- Secure API proxying keeps premium provider tokens out of the browser.
- Modular provider layer lets us add AI pipelines later.
- Frontend remains thin: map state, timeline, search, layer controls.

## Future AI modules
- wildfire-detector
- conflict-monitor
- deforestation-monitor
- illegal-fishing-detector
- disaster-alert-correlator

Each future module writes normalized GeoJSON events into the aggregation layer so the map can render them without provider-specific logic.
