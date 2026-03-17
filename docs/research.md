# OrbitalWatch provider research

## Shortlist

### NASA GIBS
- Strengths: free, global, near-real-time layers, easy WMTS access.
- Weaknesses: moderate resolution, mainly visualization-ready products.
- Commercial fit: excellent for MVP because licensing is open and cost is zero.

### ESA Copernicus / Sentinel Hub
- Strengths: strong API ergonomics, Sentinel access, commercial-friendly plans, good processing APIs.
- Weaknesses: not all advanced/commercial use is free at scale.
- Commercial fit: best upgrade path for pro-grade imagery and programmable processing.

### Planet Labs
- Strengths: premium revisit frequency, high resolution, commercial-first.
- Weaknesses: expensive for MVP, enterprise sales motion.
- Commercial fit: ideal premium tier for paying customers later.

### Google Earth Engine
- Strengths: unmatched geospatial analysis stack, giant archive.
- Weaknesses: not ideal as direct live tile backend for a simple web MVP; pricing and governance add complexity.
- Commercial fit: better as analytics pipeline than primary live map source.

### OpenWeather Satellite
- Strengths: accessible weather-centric imagery and derived products.
- Weaknesses: narrower than a general satellite intelligence platform.
- Commercial fit: optional add-on for weather-specific intelligence.

### ESA Copernicus direct access
- Strengths: open data, commercial reuse allowed with attribution.
- Weaknesses: rawer developer experience than Sentinel Hub.
- Commercial fit: excellent data source, but Sentinel Hub is the better application layer.

## Recommendation
For MVP:
1. **NASA GIBS** for global true-color, night lights, precipitation/storm-style layers.
2. **NASA FIRMS** for wildfire heat overlays.
3. **Sentinel Hub** as the first premium/commercial upgrade path.
4. **Planet Labs** as enterprise upsell for high-resolution customers.

## Overlay recommendation
- **Aircraft:** AirLabs first for commercial clarity; OpenSky only for research/non-profit friendly scenarios.
- **Ships:** AISStream for developer-friendly streaming MVP; MarineTraffic / VesselFinder for enterprise coverage later.

## Commercial strategy summary
Use free/open data to prove engagement. Charge for premium resolution, longer history, alerting, team workflows, and API access.
