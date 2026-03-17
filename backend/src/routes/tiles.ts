import type { FastifyInstance } from 'fastify';
import { getCached, setCached } from '../lib/cache.js';
import { providers } from '../lib/providers.js';

async function proxyTile(reply: any, cacheKey: string, url: string) {
  const cached = await getCached(cacheKey);
  if (cached) {
    reply.header('x-cache', 'HIT').type('image/jpeg').send(cached);
    return;
  }

  const response = await fetch(url);
  if (!response.ok) {
    reply.code(response.status).send({ error: `Tile upstream failed: ${response.status}` });
    return;
  }

  const contentType = response.headers.get('content-type') ?? 'image/jpeg';
  const buffer = Buffer.from(await response.arrayBuffer());
  await setCached(cacheKey, buffer, 900);
  reply.header('cache-control', 'public, max-age=300, stale-while-revalidate=600');
  reply.header('x-cache', 'MISS').type(contentType).send(buffer);
}

export async function tileRoutes(app: FastifyInstance) {
  app.get('/api/tiles/gibs/:layer/:time/:z/:x/:y', async (request, reply) => {
    const { layer, time, z, x, y } = request.params as Record<string, string>;
    return proxyTile(reply, `gibs:${layer}:${time}:${z}:${x}:${y}`, providers.gibs(layer, time, z, x, y));
  });

  app.get('/api/tiles/firms/:time/:z/:x/:y', async (request, reply) => {
    const { z, x, y } = request.params as Record<string, string>;
    return proxyTile(reply, `firms:${z}:${x}:${y}`, providers.firms(z, x, y));
  });
}
