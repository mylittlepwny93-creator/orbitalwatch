import type { FastifyInstance } from 'fastify';
import { getCached, setCached } from '../lib/cache.js';
import { getAircraftGeoJson, getShipsGeoJson, getWildfireGeoJson, type Bounds } from '../services/activity.js';
import { getShipProviderStatus } from '../services/ships.js';

function parseBounds(query: Partial<Record<'minLon' | 'minLat' | 'maxLon' | 'maxLat', string>>) {
  if (!query.minLon || !query.minLat || !query.maxLon || !query.maxLat) return undefined;
  return {
    minLon: Number(query.minLon),
    minLat: Number(query.minLat),
    maxLon: Number(query.maxLon),
    maxLat: Number(query.maxLat)
  } satisfies Bounds;
}

async function cachedGeoJson(reply: any, key: string, ttlSeconds: number, loader: () => Promise<unknown>) {
  const cached = await getCached(key);
  if (cached) {
    reply.header('x-cache', 'HIT').type('application/json').send(cached);
    return;
  }

  const payload = Buffer.from(JSON.stringify(await loader()));
  await setCached(key, payload, ttlSeconds);
  reply.header('cache-control', `public, max-age=${Math.floor(ttlSeconds / 2)}, stale-while-revalidate=${ttlSeconds}`);
  reply.header('x-cache', 'MISS').type('application/json').send(payload);
}

export async function activityRoutes(app: FastifyInstance) {
  app.get('/api/events/wildfires', async (request, reply) => {
    const bounds = parseBounds(request.query as Partial<Record<'minLon' | 'minLat' | 'maxLon' | 'maxLat', string>>);
    const cacheKey = bounds
      ? `wildfires:${bounds.minLon}:${bounds.minLat}:${bounds.maxLon}:${bounds.maxLat}`
      : 'wildfires:global';

    return cachedGeoJson(reply, cacheKey, 600, () => getWildfireGeoJson(bounds));
  });

  app.get('/api/activity/aircraft', async (request, reply) => {
    const bounds = parseBounds(request.query as Partial<Record<'minLon' | 'minLat' | 'maxLon' | 'maxLat', string>>);
    const cacheKey = bounds
      ? `aircraft:${bounds.minLon}:${bounds.minLat}:${bounds.maxLon}:${bounds.maxLat}`
      : 'aircraft:global';

    return cachedGeoJson(reply, cacheKey, 20, () => getAircraftGeoJson(bounds));
  });

  app.get('/api/activity/ships', async (request, reply) => {
    const bounds = parseBounds(request.query as Partial<Record<'minLon' | 'minLat' | 'maxLon' | 'maxLat', string>>);
    const cacheKey = bounds
      ? `ships:${bounds.minLon}:${bounds.minLat}:${bounds.maxLon}:${bounds.maxLat}`
      : 'ships:global';

    return cachedGeoJson(reply, cacheKey, 45, () => getShipsGeoJson(bounds));
  });

  app.get('/api/activity/ships/status', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return reply.send(getShipProviderStatus());
  });
}
