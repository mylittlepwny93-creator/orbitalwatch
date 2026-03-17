import Fastify from 'fastify';
import cors from '@fastify/cors';
import { activityRoutes } from './routes/activity.js';
import { tileRoutes } from './routes/tiles.js';

const port = Number(process.env.PORT ?? 8787);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

const app = Fastify({
  logger: true,
  trustProxy: true
});

await app.register(cors, {
  origin: (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }

    if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }

    callback(new Error(`Origin not allowed: ${origin}`), false);
  }
});
await app.register(tileRoutes);
await app.register(activityRoutes);

app.get('/health', async () => ({
  ok: true,
  service: 'orbitalwatch-api',
  env: process.env.NODE_ENV ?? 'development'
}));
app.get('/api/providers', async () => ({
  strategy: 'Open data for MVP, premium providers as paid upgrade',
  imagery: ['NASA GIBS', 'Copernicus Sentinel Hub', 'FIRMS'],
  liveActivity: ['OpenSky aircraft', 'AIS-ready ship service', 'NASA EONET wildfires'],
  overlays: ['AirLabs/OpenSky optional', 'AISStream optional']
}));

app.listen({ host: '0.0.0.0', port }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
