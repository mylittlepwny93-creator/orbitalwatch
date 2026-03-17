import { Redis } from 'ioredis';

const redisUrl = process.env.REDIS_URL;
const redis = redisUrl ? new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 }) : null;
const memoryCache = new Map<string, { value: Buffer; expiresAt: number }>();

export async function getCached(key: string) {
  if (redis) {
    try {
      const value = await redis.getBuffer(key);
      if (value) return value;
    } catch {}
  }

  const inMemory = memoryCache.get(key);
  if (!inMemory || inMemory.expiresAt < Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return inMemory.value;
}

export async function setCached(key: string, value: Buffer, ttlSeconds = 300) {
  if (redis) {
    try {
      await redis.set(key, value, 'EX', ttlSeconds);
      return;
    } catch {}
  }

  memoryCache.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}
