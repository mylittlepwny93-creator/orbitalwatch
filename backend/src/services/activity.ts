import { providers } from '../lib/providers.js';

export type Bounds = {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
};

export type ActivityResponseMeta = {
  total_found: number;
  returned: number;
  capped: boolean;
};

type ActivityFeature = {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: Record<string, unknown>;
};

export type ActivityGeoJsonResponse = {
  type: 'FeatureCollection';
  features: ActivityFeature[];
  meta: ActivityResponseMeta;
};

const VIEWPORT_MARGIN_DEGREES = 2.5;
const MAX_AIRCRAFT_FEATURES = 1500;
const MAX_SHIP_FEATURES = 1500;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function expandBounds(bounds?: Bounds) {
  if (!bounds) return undefined;
  return {
    minLon: clamp(bounds.minLon - VIEWPORT_MARGIN_DEGREES, -180, 180),
    minLat: clamp(bounds.minLat - VIEWPORT_MARGIN_DEGREES, -85, 85),
    maxLon: clamp(bounds.maxLon + VIEWPORT_MARGIN_DEGREES, -180, 180),
    maxLat: clamp(bounds.maxLat + VIEWPORT_MARGIN_DEGREES, -85, 85)
  } satisfies Bounds;
}

function withinBounds(coordinates: [number, number], bounds?: Bounds) {
  if (!bounds) return true;
  const [lon, lat] = coordinates;
  return lon >= bounds.minLon && lon <= bounds.maxLon && lat >= bounds.minLat && lat <= bounds.maxLat;
}

function distanceScore(coordinates: [number, number], bounds?: Bounds) {
  if (!bounds) return 0;
  const centerLon = (bounds.minLon + bounds.maxLon) / 2;
  const centerLat = (bounds.minLat + bounds.maxLat) / 2;
  const lonDelta = coordinates[0] - centerLon;
  const latDelta = coordinates[1] - centerLat;
  return (lonDelta * lonDelta) + (latDelta * latDelta);
}

function limitByViewportCenter(features: ActivityFeature[], bounds: Bounds | undefined, limit: number) {
  if (!bounds || features.length <= limit) {
    return {
      features,
      meta: {
        total_found: features.length,
        returned: features.length,
        capped: false
      }
    };
  }

  const limited = [...features]
    .sort((a, b) => distanceScore(a.geometry.coordinates, bounds) - distanceScore(b.geometry.coordinates, bounds))
    .slice(0, limit);

  return {
    features: limited,
    meta: {
      total_found: features.length,
      returned: limited.length,
      capped: features.length > limit
    }
  };
}

export async function getWildfireGeoJson(bounds?: Bounds): Promise<ActivityGeoJsonResponse> {
  const expandedBounds = expandBounds(bounds);
  const data = await providers.wildfireEvents();
  const features: ActivityFeature[] = (data.events ?? []).flatMap((event: any) => {
    const geometry = event.geometry?.at?.(-1);
    if (!geometry || geometry.type !== 'Point') return [];

    const coordinates = geometry.coordinates as [number, number];
    if (!withinBounds(coordinates, expandedBounds)) return [];

    return [{
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates },
      properties: {
        id: event.id,
        title: event.title,
        timestamp: geometry.date,
        intensity: event.sources?.[0]?.id ?? null,
        source: 'NASA EONET'
      }
    }];
  });

  return {
    type: 'FeatureCollection',
    features,
    meta: {
      total_found: features.length,
      returned: features.length,
      capped: false
    }
  };
}

export async function getAircraftGeoJson(bounds?: Bounds): Promise<ActivityGeoJsonResponse> {
  const expandedBounds = expandBounds(bounds);
  const data = await providers.aircraftStates(expandedBounds);
  const features: ActivityFeature[] = (data.states ?? []).flatMap((state: any[]) => {
    const lon = state[5];
    const lat = state[6];
    if (typeof lon !== 'number' || typeof lat !== 'number') return [];

    const coordinates: [number, number] = [lon, lat];
    if (!withinBounds(coordinates, expandedBounds)) return [];

    const lastContact = typeof state[4] === 'number' ? new Date(state[4] * 1000).toISOString() : null;

    return [{
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates },
      properties: {
        id: state[0],
        callsign: state[1]?.trim() || 'Unknown',
        country: state[2] || 'Unknown',
        timestamp: lastContact,
        altitude: state[7] ?? state[13] ?? null,
        velocity: state[9] ?? null,
        heading: state[10] ?? null,
        source: 'OpenSky Network'
      }
    }];
  });

  const limited = limitByViewportCenter(features, expandedBounds, MAX_AIRCRAFT_FEATURES);
  return {
    type: 'FeatureCollection',
    features: limited.features,
    meta: limited.meta
  };
}

export async function getShipsGeoJson(bounds?: Bounds): Promise<ActivityGeoJsonResponse> {
  const expandedBounds = expandBounds(bounds);
  const data = await providers.ships(expandedBounds);
  const features: ActivityFeature[] = (data.ships ?? []).flatMap((ship: any) => {
    const coordinates: [number, number] = [ship.lon, ship.lat];
    if (!withinBounds(coordinates, expandedBounds)) return [];

    return [{
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates },
      properties: {
        id: ship.id,
        name: ship.name,
        type: ship.type,
        speed: ship.speed,
        heading: ship.heading ?? null,
        timestamp: ship.updatedAt ?? null,
        intensity: ship.status ?? null,
        mmsi: ship.mmsi ?? ship.id,
        source: ship.source
      }
    }];
  });

  const limited = limitByViewportCenter(features, expandedBounds, MAX_SHIP_FEATURES);
  return {
    type: 'FeatureCollection',
    features: limited.features,
    meta: limited.meta
  };
}
