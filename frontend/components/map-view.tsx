"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, {
  LngLatLike,
  type GeoJSONSource,
  type Map as MapLibreMap,
  type MapGeoJSONFeature,
  type StyleSpecification
} from 'maplibre-gl';
import type { LayerDefinition } from '@/lib/layers';

const DEFAULT_CENTER: LngLatLike = [10.7522, 59.9139];
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? (process.env.NODE_ENV === 'development' ? 'http://localhost:8787' : 'https://api.orbitalwatch.app');
const EMPTY_TILE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WnRk9sAAAAASUVORK5CYII=';

type ViewMode = 'normal' | 'outdoor' | 'live-earth';
type ActivityCounts = { aircraft: number; ships: number; wildfires: number };
export type ActivityHealthState = 'idle' | 'loading' | 'ready' | 'error';
export type ActivityLayerStatus = {
  state: ActivityHealthState;
  count: number;
  totalFound: number;
  returned: number;
  capped: boolean;
  lastUpdated: string | null;
  error: string | null;
};
export type ActivityStatusMap = Record<ActivityLayerId, ActivityLayerStatus>;
export type MapViewportState = {
  zoom: number;
};

type ActivityFeatureProperties = {
  id: string;
  title?: string;
  timestamp?: string;
  intensity?: string | null;
  source: string;
  callsign?: string;
  altitude?: number | null;
  country?: string;
  velocity?: number | null;
  heading?: number | null;
  name?: string;
  type?: string;
  mmsi?: string;
  speed?: number | null;
};

type ActivityCollection = GeoJSON.FeatureCollection<GeoJSON.Point, ActivityFeatureProperties> & {
  meta?: {
    total_found?: number;
    returned?: number;
    capped?: boolean;
  };
};

type RasterSourceKey = 'base' | 'cloud-cover' | 'wildfire-heat' | 'storm-systems';
type ActivityLayerId = 'wildfire-markers' | 'aircraft' | 'ships';

type ActivityConfig = {
  sourceId: string;
  pointLayerId: string;
  clusterLayerId: string;
  clusterCountLayerId: string;
  color: string;
  endpoint: string;
};

const ACTIVITY_CONFIG: Record<ActivityLayerId, ActivityConfig> = {
  'wildfire-markers': {
    sourceId: 'wildfires',
    pointLayerId: 'wildfire-points',
    clusterLayerId: 'wildfire-clusters',
    clusterCountLayerId: 'wildfire-cluster-count',
    color: '#f97316',
    endpoint: '/api/events/wildfires'
  },
  aircraft: {
    sourceId: 'aircraft',
    pointLayerId: 'aircraft-points',
    clusterLayerId: 'aircraft-clusters',
    clusterCountLayerId: 'aircraft-cluster-count',
    color: '#38bdf8',
    endpoint: '/api/activity/aircraft'
  },
  ships: {
    sourceId: 'ships',
    pointLayerId: 'ship-points',
    clusterLayerId: 'ship-clusters',
    clusterCountLayerId: 'ship-cluster-count',
    color: '#34d399',
    endpoint: '/api/activity/ships'
  }
};

function buildClusterLayers(prefix: string, source: string, color: string): any[] {
  return [
    {
      id: `${prefix}-clusters`,
      type: 'circle' as const,
      source,
      filter: ['has', 'point_count'],
      minzoom: 1,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 24, 3, 20, 5, 16, 7, 12],
        'circle-color': ['step', ['get', 'point_count'], color, 10, color, 30, color],
        'circle-opacity': 0.9,
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#e2e8f0'
      }
    },
    {
      id: `${prefix}-cluster-count`,
      type: 'symbol' as const,
      source,
      filter: ['has', 'point_count'],
      minzoom: 1,
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 12,
        'text-font': ['Arial Unicode MS Bold']
      },
      paint: {
        'text-color': '#f8fafc'
      }
    }
  ];
}

function buildWildfirePointLayer(source: string, color: string) {
  return {
    id: 'wildfire-points',
    type: 'circle' as const,
    source,
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 0, 3.5, 0, 5, 2.5, 7, 6],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 2, 0, 3.5, 0, 5, 0.75, 7, 1],
      'circle-color': color,
      'circle-stroke-width': 1.2,
      'circle-stroke-color': '#fff'
    }
  };
}

function buildDirectionalSymbolLayer(id: string, source: string, iconImage: string, fallbackIconImage: string) {
  return {
    id,
    type: 'symbol' as const,
    source,
    filter: ['!', ['has', 'point_count']],
    layout: {
      'icon-image': ['case', ['!=', ['get', 'heading'], null], iconImage, fallbackIconImage],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 2, 0, 3.5, 0, 5, 0.5, 7, 0.9],
      'icon-rotate': ['coalesce', ['get', 'heading'], 0],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true
    },
    paint: {
      'icon-opacity': ['interpolate', ['linear'], ['zoom'], 2, 0, 3.5, 0, 5, 0.8, 7, 1]
    }
  };
}

function buildRasterStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© OpenStreetMap contributors'
      },
      base: {
        type: 'raster',
        tiles: [EMPTY_TILE],
        tileSize: 256,
        minzoom: 1,
        maxzoom: 9,
        attribution: 'Satellite providers'
      },
      'cloud-cover': {
        type: 'raster',
        tiles: [EMPTY_TILE],
        tileSize: 256,
        minzoom: 1,
        maxzoom: 7,
        attribution: 'Satellite providers'
      },
      'wildfire-heat': {
        type: 'raster',
        tiles: [EMPTY_TILE],
        tileSize: 256,
        minzoom: 1,
        maxzoom: 9,
        attribution: 'Satellite providers'
      },
      'storm-systems': {
        type: 'raster',
        tiles: [EMPTY_TILE],
        tileSize: 256,
        minzoom: 1,
        maxzoom: 8,
        attribution: 'Satellite providers'
      },
      wildfires: { type: 'geojson', cluster: true, clusterRadius: 40, clusterMaxZoom: 6, data: { type: 'FeatureCollection', features: [] } },
      aircraft: { type: 'geojson', cluster: true, clusterRadius: 55, clusterMaxZoom: 7, data: { type: 'FeatureCollection', features: [] } },
      ships: { type: 'geojson', cluster: true, clusterRadius: 55, clusterMaxZoom: 7, data: { type: 'FeatureCollection', features: [] } }
    },
    layers: [
      { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-opacity': 0.14, 'raster-saturation': -1 } },
      { id: 'base', type: 'raster', source: 'base', paint: { 'raster-opacity': 1, 'raster-fade-duration': 80, 'raster-resampling': 'linear' } },
      { id: 'cloud-cover', type: 'raster', source: 'cloud-cover', paint: { 'raster-opacity': 0, 'raster-fade-duration': 80, 'raster-resampling': 'linear' } },
      { id: 'wildfire-heat', type: 'raster', source: 'wildfire-heat', paint: { 'raster-opacity': 0, 'raster-fade-duration': 80, 'raster-resampling': 'linear' } },
      { id: 'storm-systems', type: 'raster', source: 'storm-systems', paint: { 'raster-opacity': 0, 'raster-fade-duration': 80, 'raster-resampling': 'linear' } },
      ...buildClusterLayers('wildfire', 'wildfires', '#f97316'),
      ...buildClusterLayers('aircraft', 'aircraft', '#38bdf8'),
      ...buildClusterLayers('ship', 'ships', '#34d399'),
      buildWildfirePointLayer('wildfires', '#f97316'),
      buildDirectionalSymbolLayer('aircraft-points', 'aircraft', 'aircraft-icon', 'aircraft-icon-neutral'),
      buildDirectionalSymbolLayer('ship-points', 'ships', 'ship-icon', 'ship-icon-neutral')
    ]
  };
}

function resolveTilePath(layer: LayerDefinition, time: string) {
  if (!layer.tilePath) return EMPTY_TILE;
  const resolvedTime = layer.timeMode === 'static' ? 'default' : time;
  return `${API_BASE_URL}${layer.tilePath.replace('{time}', resolvedTime)}`;
}

function formatMetric(value: number | null | undefined, suffix: string, digits = 0) {
  if (value == null || Number.isNaN(value)) return 'Unavailable';
  return `${value.toFixed(digits)} ${suffix}`;
}

function toPopupHtml(layerId: ActivityLayerId, properties: ActivityFeatureProperties) {
  if (layerId === 'aircraft') {
    return `<div style="color:#0f172a;font-family:Arial,Helvetica,sans-serif;min-width:220px"><div style="font-weight:700;margin-bottom:6px">✈️ ${properties.callsign ?? 'Unknown aircraft'}</div><div><strong>Altitude:</strong> ${formatMetric(properties.altitude, 'm')}</div><div><strong>Speed:</strong> ${formatMetric(properties.velocity, 'm/s')}</div><div><strong>Heading:</strong> ${formatMetric(properties.heading, '°')}</div><div><strong>Country:</strong> ${properties.country ?? 'Unknown'}</div><div><strong>Updated:</strong> ${properties.timestamp ? new Date(properties.timestamp).toLocaleString() : 'Unavailable'}</div><div><strong>Source:</strong> ${properties.source}</div></div>`;
  }
  if (layerId === 'ships') {
    return `<div style="color:#0f172a;font-family:Arial,Helvetica,sans-serif;min-width:220px"><div style="font-weight:700;margin-bottom:6px">🚢 ${properties.name ?? 'Unknown vessel'}</div><div><strong>Type:</strong> ${properties.type ?? 'Unavailable'}</div><div><strong>MMSI:</strong> ${properties.mmsi ?? 'Unavailable'}</div><div><strong>Status:</strong> ${properties.intensity ?? 'Unavailable'}</div><div><strong>Speed:</strong> ${formatMetric(properties.speed, 'kn', 1)}</div><div><strong>Heading:</strong> ${formatMetric(properties.heading, '°')}</div><div><strong>Updated:</strong> ${properties.timestamp ? new Date(properties.timestamp).toLocaleString() : 'Unavailable'}</div><div><strong>Source:</strong> ${properties.source}</div></div>`;
  }
  return `<div style="color:#0f172a;font-family:Arial,Helvetica,sans-serif;min-width:220px"><div style="font-weight:700;margin-bottom:6px">🔥 ${properties.title ?? 'Wildfire event'}</div><div><strong>Timestamp:</strong> ${properties.timestamp ? new Date(properties.timestamp).toLocaleString() : 'Unavailable'}</div><div><strong>Intensity:</strong> ${properties.intensity ?? 'Unavailable'}</div><div><strong>Source:</strong> ${properties.source}</div></div>`;
}

function emptyActivityStatus(): ActivityStatusMap {
  return {
    'wildfire-markers': { state: 'idle', count: 0, totalFound: 0, returned: 0, capped: false, lastUpdated: null, error: null },
    aircraft: { state: 'idle', count: 0, totalFound: 0, returned: 0, capped: false, lastUpdated: null, error: null },
    ships: { state: 'idle', count: 0, totalFound: 0, returned: 0, capped: false, lastUpdated: null, error: null }
  };
}

function sameActivityStatus(a: ActivityLayerStatus, b: ActivityLayerStatus) {
  return a.state === b.state
    && a.count === b.count
    && a.totalFound === b.totalFound
    && a.returned === b.returned
    && a.capped === b.capped
    && a.lastUpdated === b.lastUpdated
    && a.error === b.error;
}

function serializeFeatureCollection(data: ActivityCollection) {
  return JSON.stringify(data.features.map((feature) => ({
    id: feature.properties.id,
    c: feature.geometry.coordinates,
    t: feature.properties.timestamp ?? null,
    h: feature.properties.heading ?? null,
    s: feature.properties.speed ?? null,
    i: feature.properties.intensity ?? null
  })));
}

function makeIcon(draw: (ctx: CanvasRenderingContext2D, size: number) => void) {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, size);
  return {
    width: size,
    height: size,
    data: ctx.getImageData(0, 0, size, size).data
  };
}

let runtimeIconsCache: ReadonlyArray<{ name: string; image: ReturnType<typeof makeIcon> }> | null = null;

function getRuntimeIcons() {
  if (runtimeIconsCache) return runtimeIconsCache;

  runtimeIconsCache = [
    {
      name: 'aircraft-icon',
      image: makeIcon((ctx, size) => {
        ctx.translate(size / 2, size / 2);
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -24);
        ctx.lineTo(8, -4);
        ctx.lineTo(20, 0);
        ctx.lineTo(20, 6);
        ctx.lineTo(7, 5);
        ctx.lineTo(5, 18);
        ctx.lineTo(11, 24);
        ctx.lineTo(11, 28);
        ctx.lineTo(0, 23);
        ctx.lineTo(-11, 28);
        ctx.lineTo(-11, 24);
        ctx.lineTo(-5, 18);
        ctx.lineTo(-7, 5);
        ctx.lineTo(-20, 6);
        ctx.lineTo(-20, 0);
        ctx.lineTo(-8, -4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      })
    },
    {
      name: 'aircraft-icon-neutral',
      image: makeIcon((ctx, size) => {
        ctx.translate(size / 2, size / 2);
        ctx.fillStyle = '#94a3b8';
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, 0);
        ctx.moveTo(0, -14);
        ctx.lineTo(0, 14);
        ctx.stroke();
      })
    },
    {
      name: 'ship-icon',
      image: makeIcon((ctx, size) => {
        ctx.translate(size / 2, size / 2);
        ctx.fillStyle = '#34d399';
        ctx.strokeStyle = '#d1fae5';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -24);
        ctx.lineTo(12, -4);
        ctx.lineTo(12, 14);
        ctx.lineTo(0, 24);
        ctx.lineTo(-12, 14);
        ctx.lineTo(-12, -4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-6, -2);
        ctx.lineTo(6, -2);
        ctx.moveTo(-6, 6);
        ctx.lineTo(6, 6);
        ctx.stroke();
      })
    },
    {
      name: 'ship-icon-neutral',
      image: makeIcon((ctx, size) => {
        ctx.translate(size / 2, size / 2);
        ctx.fillStyle = '#94a3b8';
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -18);
        ctx.lineTo(10, 4);
        ctx.lineTo(10, 12);
        ctx.lineTo(0, 18);
        ctx.lineTo(-10, 12);
        ctx.lineTo(-10, 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      })
    }
  ] as const;

  return runtimeIconsCache;
}

function addRuntimeIcons(map: MapLibreMap) {
  for (const icon of getRuntimeIcons()) {
    if (!icon.image) continue;
    if (!map.hasImage(icon.name)) {
      map.addImage(icon.name, icon.image, { pixelRatio: 2 });
    }
  }
}

export function MapView({
  baseLayer,
  activeOverlays,
  time,
  search,
  mapVersion,
  mode,
  onToggleFullscreen,
  onCountsChange,
  onActivityStatusChange,
  onViewportStateChange
}: {
  baseLayer: LayerDefinition;
  activeOverlays: LayerDefinition[];
  time: string;
  search: string;
  mapVersion: number;
  mode: ViewMode;
  onToggleFullscreen: () => void;
  onCountsChange: (counts: ActivityCounts) => void;
  onActivityStatusChange?: (status: ActivityStatusMap) => void;
  onViewportStateChange?: (state: MapViewportState) => void;
}) {
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activityAbortRefs = useRef<Partial<Record<ActivityLayerId, AbortController>>>({});
  const activityIntervalsRef = useRef<Partial<Record<ActivityLayerId, ReturnType<typeof setInterval>>>>({});
  const activityStatusRef = useRef<ActivityStatusMap>(emptyActivityStatus());
  const refreshRevisionRef = useRef<Partial<Record<ActivityLayerId, number>>>({});
  const moveRefreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityHashesRef = useRef<Partial<Record<ActivityLayerId, string>>>({});
  const countsRef = useRef<ActivityCounts>({ aircraft: 0, ships: 0, wildfires: 0 });
  const [loading, setLoading] = useState(true);

  const overlayMap = useMemo(() => {
    const next = new globalThis.Map<string, LayerDefinition>();
    for (const layer of activeOverlays) next.set(layer.id, layer);
    return next;
  }, [activeOverlays]);
  const overlaySignature = useMemo(
    () => activeOverlays.map((layer) => `${layer.id}:${layer.refreshMs ?? 0}`).sort().join('|'),
    [activeOverlays]
  );

  const updateActivityStatus = (layerId: ActivityLayerId, patch: Partial<ActivityLayerStatus>) => {
    const current = activityStatusRef.current[layerId];
    const nextLayerStatus = {
      ...current,
      ...patch
    };
    if (sameActivityStatus(current, nextLayerStatus)) return;
    activityStatusRef.current = {
      ...activityStatusRef.current,
      [layerId]: nextLayerStatus
    };
    onActivityStatusChange?.(activityStatusRef.current);
  };

  const setCount = (layerId: ActivityLayerId, value: number) => {
    const key = layerId === 'wildfire-markers' ? 'wildfires' : layerId;
    if (countsRef.current[key] === value) return;
    countsRef.current = { ...countsRef.current, [key]: value };
    onCountsChange(countsRef.current);
  };

  const clearActivityLayer = (layerId: ActivityLayerId, source?: GeoJSONSource) => {
    const nextData: ActivityCollection = { type: 'FeatureCollection', features: [] };
    const nextHash = serializeFeatureCollection(nextData);
    if (lastActivityHashesRef.current[layerId] !== nextHash && source) {
      source.setData(nextData);
      lastActivityHashesRef.current[layerId] = nextHash;
    }
    setCount(layerId, 0);
    updateActivityStatus(layerId, { state: 'idle', count: 0, totalFound: 0, returned: 0, capped: false, lastUpdated: null, error: null });
  };

  const loadActivity = async (layerId: ActivityLayerId) => {
    const map = mapRef.current;
    if (!map) return;

    const layer = overlayMap.get(layerId);
    const source = map.getSource(ACTIVITY_CONFIG[layerId].sourceId) as GeoJSONSource | undefined;
    if (!source) return;

    activityAbortRefs.current[layerId]?.abort();

    if (!layer) {
      clearActivityLayer(layerId, source);
      return;
    }

    const controller = new AbortController();
    activityAbortRefs.current[layerId] = controller;
    const revision = (refreshRevisionRef.current[layerId] ?? 0) + 1;
    refreshRevisionRef.current[layerId] = revision;
    const bounds = map.getBounds();
    const params = new URLSearchParams({ minLon: String(bounds.getWest()), minLat: String(bounds.getSouth()), maxLon: String(bounds.getEast()), maxLat: String(bounds.getNorth()) });
    updateActivityStatus(layerId, { state: 'loading', error: null });

    try {
      const response = await fetch(`${API_BASE_URL}${ACTIVITY_CONFIG[layerId].endpoint}?${params.toString()}`, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as ActivityCollection;
      const nextHash = serializeFeatureCollection(data);
      if (!controller.signal.aborted && refreshRevisionRef.current[layerId] === revision) {
        if (lastActivityHashesRef.current[layerId] !== nextHash) {
          source.setData(data);
          lastActivityHashesRef.current[layerId] = nextHash;
        }
        const totalFound = data.meta?.total_found ?? data.features.length;
        const returned = data.meta?.returned ?? data.features.length;
        const capped = data.meta?.capped ?? false;
        setCount(layerId, data.features.length);
        updateActivityStatus(layerId, { state: 'ready', count: data.features.length, totalFound, returned, capped, lastUpdated: new Date().toISOString(), error: null });
      }
    } catch (error) {
      if (!controller.signal.aborted && refreshRevisionRef.current[layerId] === revision) {
        const emptyData: ActivityCollection = { type: 'FeatureCollection', features: [] };
        const nextHash = serializeFeatureCollection(emptyData);
        if (lastActivityHashesRef.current[layerId] !== nextHash) {
          source.setData(emptyData);
          lastActivityHashesRef.current[layerId] = nextHash;
        }
        setCount(layerId, 0);
        updateActivityStatus(layerId, { state: 'error', count: 0, totalFound: 0, returned: 0, capped: false, error: error instanceof Error ? error.message : 'Unknown error' });
      }
    }
  };

  const configureActivityPolling = (layerId: ActivityLayerId) => {
    const layer = overlayMap.get(layerId);
    if (activityIntervalsRef.current[layerId]) {
      clearInterval(activityIntervalsRef.current[layerId]);
      delete activityIntervalsRef.current[layerId];
    }
    if (!layer?.refreshMs) return;
    activityIntervalsRef.current[layerId] = setInterval(() => {
      const map = mapRef.current;
      if (!map || map.isMoving()) return;
      void loadActivity(layerId);
    }, layer.refreshMs);
  };

  const syncSources = () => {
    const map = mapRef.current;
    if (!map) return;

    const setRasterSource = (key: RasterSourceKey, layer?: LayerDefinition | null, forceOpacity?: number) => {
      const source = map.getSource(key) as maplibregl.RasterTileSource | undefined;
      if (!source) return;
      const tileUrl = layer ? resolveTilePath(layer, time) : EMPTY_TILE;
      source.setTiles([tileUrl]);
      if (layer?.maxNativeZoom) source.maxzoom = layer.maxNativeZoom;
      map.setPaintProperty(key, 'raster-opacity', forceOpacity ?? layer?.opacity ?? (key === 'base' ? 1 : 0));
    };

    const cloudOpacity = mode === 'outdoor' ? 0.38 : overlayMap.get('cloud-cover')?.opacity;
    const stormOpacity = mode === 'outdoor' ? 0.42 : mode === 'live-earth' ? 0.35 : overlayMap.get('storm-systems')?.opacity;

    setRasterSource('base', baseLayer, 1);
    setRasterSource('cloud-cover', overlayMap.get('cloud-cover') ?? null, overlayMap.get('cloud-cover') ? cloudOpacity : 0);
    setRasterSource('wildfire-heat', overlayMap.get('wildfire-heat') ?? null);
    setRasterSource('storm-systems', overlayMap.get('storm-systems') ?? null, overlayMap.get('storm-systems') ? stormOpacity : 0);

    map.setPaintProperty('osm', 'raster-opacity', mode === 'live-earth' ? 0.08 : 0.14);

    (Object.keys(ACTIVITY_CONFIG) as ActivityLayerId[]).forEach((layerId) => {
      const visible = overlayMap.has(layerId) ? 'visible' : 'none';
      const { clusterLayerId, clusterCountLayerId, pointLayerId } = ACTIVITY_CONFIG[layerId];
      map.setLayoutProperty(clusterLayerId, 'visibility', visible);
      map.setLayoutProperty(clusterCountLayerId, 'visibility', visible);
      map.setLayoutProperty(pointLayerId, 'visibility', visible);
      configureActivityPolling(layerId);
      if (overlayMap.has(layerId)) {
        void loadActivity(layerId);
      } else {
        const source = map.getSource(ACTIVITY_CONFIG[layerId].sourceId) as GeoJSONSource | undefined;
        clearActivityLayer(layerId, source);
      }
    });
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({ container: containerRef.current, style: buildRasterStyle(), center: DEFAULT_CENTER, zoom: 2, minZoom: 1, maxZoom: 9, attributionControl: false, renderWorldCopies: true, refreshExpiredTiles: false, fadeDuration: 80 });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false, showCompass: false }), 'top-right');

    map.on('load', () => {
      addRuntimeIcons(map);
      mapRef.current = map;
      onViewportStateChange?.({ zoom: map.getZoom() });
      syncSources();
      setLoading(false);
    });
    map.on('dataloading', () => setLoading(true));
    map.on('idle', () => setLoading(false));

    (Object.keys(ACTIVITY_CONFIG) as ActivityLayerId[]).forEach((layerId) => {
      const config = ACTIVITY_CONFIG[layerId];
      map.on('click', config.clusterLayerId, async (event) => {
        const feature = event.features?.[0] as MapGeoJSONFeature | undefined;
        const clusterId = feature?.properties?.cluster_id;
        const source = map.getSource(config.sourceId) as GeoJSONSource | undefined;
        if (!source || clusterId == null || !feature) return;
        const zoom = await source.getClusterExpansionZoom(clusterId);
        const coordinates = (feature.geometry as GeoJSON.Point).coordinates as [number, number];
        map.easeTo({ center: coordinates, zoom, duration: 500 });
      });
      map.on('click', config.pointLayerId, (event) => {
        const feature = event.features?.[0] as GeoJSON.Feature<GeoJSON.Point, ActivityFeatureProperties> | undefined;
        if (!feature) return;
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ closeButton: true, closeOnClick: true, maxWidth: '320px' }).setLngLat(feature.geometry.coordinates as [number, number]).setHTML(toPopupHtml(layerId, feature.properties)).addTo(map);
      });
      for (const interactiveLayerId of [config.clusterLayerId, config.pointLayerId]) {
        map.on('mouseenter', interactiveLayerId, () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', interactiveLayerId, () => { map.getCanvas().style.cursor = ''; });
      }
    });

    const moveHandler = () => {
      onViewportStateChange?.({ zoom: map.getZoom() });
      if (moveRefreshTimeoutRef.current) clearTimeout(moveRefreshTimeoutRef.current);
      moveRefreshTimeoutRef.current = setTimeout(() => {
        (Object.keys(ACTIVITY_CONFIG) as ActivityLayerId[]).forEach((layerId) => {
          if (overlayMap.has(layerId)) void loadActivity(layerId);
        });
      }, 300);
    };
    map.on('moveend', moveHandler);
    map.on('zoomend', () => onViewportStateChange?.({ zoom: map.getZoom() }));

    return () => {
      Object.values(activityAbortRefs.current).forEach((controller) => controller?.abort());
      Object.values(activityIntervalsRef.current).forEach((interval) => interval && clearInterval(interval));
      if (moveRefreshTimeoutRef.current) clearTimeout(moveRefreshTimeoutRef.current);
      popupRef.current?.remove();
      map.off('moveend', moveHandler);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current) return;
    syncSources();
  }, [baseLayer, overlaySignature, time, mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: DEFAULT_CENTER, zoom: 2, essential: true });
  }, [mapVersion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !search.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(search)}`, { signal: controller.signal, headers: { 'Accept-Language': 'en' } });
        const results = await response.json();
        if (results?.[0]) map.flyTo({ center: [Number(results[0].lon), Number(results[0].lat)], zoom: 6, essential: true });
      } catch {}
    }, 450);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [search]);

  return (
    <div className={`relative h-[72vh] overflow-hidden rounded-[28px] border ${mode === 'live-earth' ? 'border-sky-500/40 shadow-sky-950/30' : mode === 'outdoor' ? 'border-emerald-500/30 shadow-emerald-950/20' : 'border-slate-800'} bg-slate-950/80 shadow-2xl shadow-black/40`}>
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-slate-950/80 to-transparent" />
      <div className="absolute right-4 top-4 flex items-center gap-2 rounded-full border border-slate-700/70 bg-slate-900/80 px-3 py-2 text-xs text-slate-200 backdrop-blur">
        <span className={`inline-block h-2.5 w-2.5 rounded-full ${loading ? 'bg-amber-400' : 'bg-emerald-400'}`} />
        {loading ? 'Loading imagery…' : 'Live view ready'}
      </div>
      <div className="absolute left-4 top-4">
        <button onClick={onToggleFullscreen} className="rounded-full border border-slate-700 bg-slate-900/80 px-3 py-2 text-sm text-slate-100 backdrop-blur hover:border-cyan-500">
          Fullscreen
        </button>
      </div>
    </div>
  );
}
