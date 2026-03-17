"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Activity, Layers, Plane, Radar, Satellite, Search, Ship, CloudLightning } from 'lucide-react';
import { MapView, type ActivityStatusMap, type MapViewportState } from '@/components/map-view';
import { baseLayers, overlayLayers, sourceOptions, type SourceOption } from '@/lib/layers';
import { timelineOptions } from '@/lib/time';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? (process.env.NODE_ENV === 'development' ? 'http://localhost:8787' : 'https://api.orbitalwatch.app');

const OUTDOOR_OVERLAYS = ['cloud-cover', 'wildfire-markers', 'storm-systems'] as const;
const LIVE_EARTH_OVERLAYS = ['aircraft', 'ships', 'wildfire-markers', 'storm-systems'] as const;
const LIVE_EARTH_IDS = ['aircraft', 'ships', 'wildfire-markers', 'storm-systems'] as const;
const LIVE_EARTH_ACTIVITY_IDS = ['aircraft', 'ships', 'wildfire-markers'] as const;

type ViewMode = 'normal' | 'outdoor' | 'live-earth';

type ActivityCounts = {
  aircraft: number;
  ships: number;
  wildfires: number;
};

type ActivityPanelRow = {
  id: string;
  label: string;
  checked: boolean;
  icon: ReactNode;
  provider: string;
  visibleText: string;
  totalText: string;
  countSummary: string;
  subtleHint: string | null;
  stateTone: string;
  stateLabel: string;
  refreshText: string;
  errorText: string | null;
};

type ShipProviderStatus = {
  provider_name: string;
  connection_state: 'connected' | 'reconnecting' | 'disconnected';
  last_message_timestamp: string | null;
  last_error: string | null;
  uptime_since_connection: string | null;
  reconnect_count: number;
  messages_received: number;
  vessels_currently_tracked: number;
  configured: boolean;
};

function initialActivityStatus(): ActivityStatusMap {
  return {
    aircraft: { state: 'idle', count: 0, totalFound: 0, returned: 0, capped: false, lastUpdated: null, error: null },
    ships: { state: 'idle', count: 0, totalFound: 0, returned: 0, capped: false, lastUpdated: null, error: null },
    'wildfire-markers': { state: 'idle', count: 0, totalFound: 0, returned: 0, capped: false, lastUpdated: null, error: null }
  };
}

function formatRefresh(value: string | null) {
  if (!value) return 'Waiting for first refresh';
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function mapShipState(status: ShipProviderStatus | null, enabled: boolean) {
  if (!enabled) return { label: 'Disabled', tone: 'text-slate-400' };
  if (!status?.configured) return { label: 'Provider issue', tone: 'text-rose-300' };
  if (status.connection_state === 'connected') return { label: 'Live', tone: 'text-emerald-300' };
  if (status.connection_state === 'reconnecting') return { label: 'Reconnecting', tone: 'text-amber-300' };
  return { label: 'Connecting', tone: 'text-slate-300' };
}

export function Dashboard() {
  const times = useMemo(() => timelineOptions(), []);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [baseLayerId, setBaseLayerId] = useState(baseLayers[0].id);
  const [selectedSource, setSelectedSource] = useState<SourceOption>('NASA GIBS');
  const [enabledOverlays, setEnabledOverlays] = useState<string[]>(
    overlayLayers.filter((layer) => layer.defaultOn).map((layer) => layer.id)
  );
  const [timeIndex, setTimeIndex] = useState(0);
  const [search, setSearch] = useState('');
  const [mapVersion, setMapVersion] = useState(0);
  const [mode, setMode] = useState<ViewMode>('normal');
  const [activityCounts, setActivityCounts] = useState<ActivityCounts>({ aircraft: 0, ships: 0, wildfires: 0 });
  const [activityStatus, setActivityStatus] = useState<ActivityStatusMap>(initialActivityStatus);
  const [shipProviderStatus, setShipProviderStatus] = useState<ShipProviderStatus | null>(null);
  const [viewportState, setViewportState] = useState<MapViewportState>({ zoom: 2 });

  const baseLayer = baseLayers.find((layer) => layer.id === baseLayerId) ?? baseLayers[0];
  const activeTime = times[timeIndex]?.value ?? times[0].value;
  const activeOverlays = useMemo(
    () => overlayLayers.filter((layer) => enabledOverlays.includes(layer.id)),
    [enabledOverlays]
  );
  const activeLegends = useMemo(
    () => activeOverlays.flatMap((layer) => (layer.legend ? [{ title: layer.name, items: layer.legend }] : [])),
    [activeOverlays]
  );

  const resetView = () => setMapVersion((value) => value + 1);

  const applyMode = (nextMode: ViewMode) => {
    setMode(nextMode);

    if (nextMode === 'normal') {
      return;
    }

    setBaseLayerId('true-color');
    setSelectedSource('NASA GIBS');
    setTimeIndex(0);

    if (nextMode === 'outdoor') {
      setEnabledOverlays((current) => Array.from(new Set([...current.filter((id) => !LIVE_EARTH_OVERLAYS.includes(id as (typeof LIVE_EARTH_OVERLAYS)[number])), ...OUTDOOR_OVERLAYS])));
      return;
    }

    setEnabledOverlays((current) => Array.from(new Set([...current.filter((id) => id !== 'cloud-cover' && id !== 'wildfire-heat'), ...LIVE_EARTH_OVERLAYS])));
  };

  const toggleOverlay = (layerId: string) => {
    setMode('normal');
    setEnabledOverlays((current) => (current.includes(layerId) ? current.filter((id) => id !== layerId) : [...current, layerId]));
  };

  const toggleFullscreen = async () => {
    const root = rootRef.current;
    if (!root) return;

    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }

    await root.requestFullscreen();
  };

  const modeText: Record<ViewMode, string> = {
    normal: 'Manual satellite exploration mode.',
    outdoor: 'True color + clouds + wildfire alerts + storms, tuned for outdoor decisions.',
    'live-earth': 'Aircraft + ships + wildfires + storms, tuned for real-time situational awareness.'
  };

  useEffect(() => {
    const shipsEnabled = enabledOverlays.includes('ships');
    if (!shipsEnabled) return;

    let cancelled = false;
    const loadShipStatus = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/activity/ships/status`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json() as ShipProviderStatus;
        if (!cancelled) {
          setShipProviderStatus((current) => JSON.stringify(current) === JSON.stringify(data) ? current : data);
        }
      } catch {
        if (!cancelled) {
          setShipProviderStatus((current) => current ? { ...current, connection_state: 'disconnected', last_error: current.last_error ?? 'Status unavailable' } : null);
        }
      }
    };

    void loadShipStatus();
    const interval = setInterval(() => void loadShipStatus(), 15000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [enabledOverlays]);

  const activityCards = useMemo<ActivityPanelRow[]>(() => {
    const rows: ActivityPanelRow[] = LIVE_EARTH_ACTIVITY_IDS.flatMap((id) => {
      const layer = overlayLayers.find((candidate) => candidate.id === id);
      if (!layer) return [];

      const checked = enabledOverlays.includes(id);
      const status = activityStatus[id];
      const icon = id === 'aircraft'
        ? <Plane className="h-4 w-4 text-sky-400" />
        : id === 'ships'
          ? <Ship className="h-4 w-4 text-emerald-400" />
          : <Radar className="h-4 w-4 text-orange-400" />;

      const shipState = id === 'ships' ? mapShipState(shipProviderStatus, checked) : null;
      const stateTone = id === 'ships'
        ? shipState?.tone ?? 'text-slate-400'
        : status.state === 'ready'
          ? 'text-emerald-300'
          : status.state === 'loading'
            ? 'text-amber-300'
            : status.state === 'error'
              ? 'text-rose-300'
              : 'text-slate-400';
      const stateLabel = id === 'ships'
        ? shipState?.label ?? 'Off'
        : status.state === 'ready'
          ? 'Live'
          : status.state === 'loading'
            ? 'Connecting'
            : status.state === 'error'
              ? 'Provider issue'
              : checked
                ? 'Connecting'
                : 'Off';

      const totalText = id === 'wildfire-markers'
        ? String(status.totalFound || status.count)
        : String(status.totalFound);
      const visibleText = String(status.count);
      const countSummary = id === 'wildfire-markers'
        ? totalText
        : `${visibleText} / ${totalText}${status.capped ? ' (limited)' : ''}`;
      const subtleHint = checked && status.capped ? 'Nearest objects prioritized by the server.' : null;

      return [{
        id,
        label: layer.name,
        checked,
        icon,
        provider: id === 'ships' ? (shipProviderStatus?.provider_name ?? layer.provider) : layer.provider,
        visibleText,
        totalText,
        countSummary,
        subtleHint,
        stateTone,
        stateLabel,
        refreshText: id === 'ships' ? formatRefresh(shipProviderStatus?.last_message_timestamp ?? null) : formatRefresh(status.lastUpdated),
        errorText: id === 'ships' && checked ? (shipProviderStatus?.last_error ?? null) : checked ? status.error : null
      }];
    });

    rows.push({
      id: 'storm-systems',
      label: 'Storms',
      checked: enabledOverlays.includes('storm-systems'),
      icon: <CloudLightning className="h-4 w-4 text-violet-400" />,
      provider: 'NASA GIBS',
      visibleText: '—',
      totalText: '—',
      countSummary: 'Raster overlay',
      subtleHint: null,
      stateTone: enabledOverlays.includes('storm-systems') ? 'text-emerald-300' : 'text-slate-400',
      stateLabel: enabledOverlays.includes('storm-systems') ? 'Live' : 'Off',
      refreshText: 'Imagery layer',
      errorText: null
    });

    return rows;
  }, [activityStatus, enabledOverlays, shipProviderStatus]);

  const showZoomHint = useMemo(() => {
    if (viewportState.zoom >= 4.5) return false;
    return activityCards.some((card) => {
      if (!card.checked) return false;
      if (card.id === 'storm-systems') return false;
      const visible = Number(card.visibleText);
      const total = Number(card.totalText);
      return Number.isFinite(visible) && Number.isFinite(total) && total > Math.max(visible * 2, visible + 25);
    });
  }, [activityCards, viewportState.zoom]);

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(8,145,178,0.18),_transparent_30%),linear-gradient(180deg,_#020617,_#020617)] text-slate-100">
      <div ref={rootRef} className="mx-auto flex min-h-screen max-w-[1600px] flex-col gap-4 px-3 py-3 lg:px-5 lg:py-5">
        <section className="rounded-[28px] border border-slate-800/80 bg-slate-900/70 p-4 shadow-2xl shadow-black/30 backdrop-blur lg:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.35em] text-cyan-400">OrbitalWatch</p>
              <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Smooth satellite intelligence viewer</h1>
              <p className="mt-2 max-w-3xl text-sm text-slate-300">Explore Earth with cleaner rendering, faster tiles, wildfire events, and modular overlays ready for the fun future stuff.</p>
            </div>

            <div className="grid gap-3 md:grid-cols-[minmax(260px,1fr)_auto_auto_auto] md:items-center">
              <label className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-950/80 px-4 py-3 text-sm text-slate-300">
                <Search className="h-4 w-4 text-cyan-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search city, region, event area..."
                  className="w-full bg-transparent text-slate-100 outline-none placeholder:text-slate-500"
                />
              </label>

              <button onClick={resetView} className="rounded-2xl border border-slate-800 bg-slate-950/80 px-4 py-3 text-sm text-slate-200 hover:border-cyan-500">
                Reset zoom
              </button>

              <button onClick={toggleFullscreen} className="rounded-2xl border border-slate-800 bg-slate-950/80 px-4 py-3 text-sm text-slate-200 hover:border-cyan-500">
                Fullscreen
              </button>

              <div className="rounded-2xl border border-slate-800 bg-slate-950/80 px-4 py-3 text-sm text-slate-300">
                <div className="text-xs uppercase tracking-wide text-slate-500">Imagery timestamp</div>
                <div className="mt-1 font-medium text-slate-100">{activeTime}</div>
              </div>
            </div>
          </div>
        </section>

        <section className="grid flex-1 gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
          <aside className="rounded-[28px] border border-slate-800/80 bg-slate-900/65 p-5 shadow-xl shadow-black/20 backdrop-blur">
            <div className="space-y-6">
              <div className={`rounded-2xl border px-4 py-3 ${mode === 'outdoor' ? 'border-emerald-500/40 bg-emerald-500/10' : mode === 'live-earth' ? 'border-sky-500/40 bg-sky-500/10' : 'border-slate-800 bg-slate-950/40'}`}>
                <div className="text-xs uppercase tracking-[0.25em] text-slate-500">View mode</div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {([
                    ['normal', 'Normal'],
                    ['outdoor', 'Outdoor'],
                    ['live-earth', 'Live Earth']
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      onClick={() => applyMode(value)}
                      className={`rounded-xl border px-3 py-2 text-sm transition ${mode === value ? value === 'outdoor' ? 'border-emerald-500 bg-emerald-500/15 text-emerald-100' : value === 'live-earth' ? 'border-sky-500 bg-sky-500/15 text-sky-100' : 'border-cyan-500 bg-cyan-500/10 text-cyan-100' : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="text-xs text-slate-400">{modeText[mode]}</div>
                  <span className={`rounded-full px-3 py-1 text-xs font-medium ${mode === 'outdoor' ? 'bg-emerald-500/20 text-emerald-200' : mode === 'live-earth' ? 'bg-sky-500/20 text-sky-200' : 'bg-slate-800 text-slate-300'}`}>
                    {mode === 'live-earth' ? 'Live Earth' : mode === 'outdoor' ? 'Outdoor' : 'Normal'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="text-[11px] uppercase tracking-wide text-slate-500">Aircraft</div>
                  <div className="mt-1 text-xl font-semibold text-sky-300">{activityCounts.aircraft}</div>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="text-[11px] uppercase tracking-wide text-slate-500">Ships</div>
                  <div className="mt-1 text-xl font-semibold text-emerald-300">{activityCounts.ships}</div>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="text-[11px] uppercase tracking-wide text-slate-500">Wildfires</div>
                  <div className="mt-1 text-xl font-semibold text-orange-300">{activityCounts.wildfires}</div>
                </div>
              </div>

              <div>
                <div className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-200">
                  <Satellite className="h-4 w-4 text-cyan-400" /> Satellite source
                </div>
                <div className="grid gap-2">
                  {sourceOptions.map((source) => (
                    <button
                      key={source}
                      onClick={() => setSelectedSource(source)}
                      className={`rounded-2xl border px-3 py-2 text-left text-sm transition ${selectedSource === source ? 'border-cyan-500 bg-cyan-500/10 text-cyan-100' : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'}`}
                    >
                      {source}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-200">
                  <Layers className="h-4 w-4 text-cyan-400" /> Base layers
                </div>
                <div className="grid gap-2">
                  {baseLayers.map((layer) => (
                    <button
                      key={layer.id}
                      onClick={() => {
                        setMode('normal');
                        setBaseLayerId(layer.id);
                        setSelectedSource(layer.provider);
                      }}
                      className={`rounded-2xl border px-3 py-3 text-left transition ${baseLayerId === layer.id ? 'border-cyan-500 bg-cyan-500/10' : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-medium text-slate-100">{layer.name}</div>
                        <div className="text-[11px] uppercase tracking-wide text-slate-500">{layer.timeMode === 'static' ? 'Static' : 'Timed'}</div>
                      </div>
                      <div className="mt-1 text-xs text-slate-400">{layer.description}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-200">
                  <Radar className="h-4 w-4 text-cyan-400" /> Overlay toggles
                </div>
                <div className="space-y-2">
                  {overlayLayers.filter((layer) => layer.kind !== 'activity').map((layer) => {
                    const checked = enabledOverlays.includes(layer.id);
                    return (
                      <label key={layer.id} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-3 text-sm">
                        <input type="checkbox" checked={checked} onChange={() => toggleOverlay(layer.id)} className="mt-1 h-4 w-4 rounded border-slate-700 bg-slate-900 text-cyan-500" />
                        <div>
                          <div className="font-medium text-slate-100">{layer.name}</div>
                          <div className="mt-1 text-xs text-slate-400">{layer.description}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-200">
                  <Activity className="h-4 w-4 text-cyan-400" /> Live Earth Activity
                </div>
                <div className="space-y-2">
                  {activityCards.map((card) => (
                    <button key={card.id} onClick={() => toggleOverlay(card.id)} className={`w-full rounded-2xl border px-3 py-3 text-left transition ${card.checked ? 'border-cyan-500 bg-cyan-500/10 text-cyan-100' : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'}`}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-3">{card.icon}<span>{card.label}</span></span>
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${card.checked ? 'bg-slate-900/70 text-slate-100' : 'bg-slate-900/50 text-slate-400'}`}>{card.checked ? card.stateLabel : 'Off'}</span>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-3 text-xs text-slate-400 sm:grid-cols-4">
                        <div>
                          <div className="uppercase tracking-wide text-slate-500">Provider</div>
                          <div className="mt-1 text-slate-300">{card.provider}</div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-slate-500">Visible</div>
                          <div className="mt-1 text-slate-100">{card.visibleText}</div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-slate-500">Total found</div>
                          <div className="mt-1 text-slate-100">{card.totalText}</div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-slate-500">State</div>
                          <div className={`mt-1 ${card.stateTone}`}>{card.checked ? card.stateLabel : 'Off'}</div>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 text-xs">
                        <span className="text-slate-200">{card.countSummary}</span>
                        <span className="text-slate-400">{card.refreshText}</span>
                      </div>
                      {card.subtleHint ? <div className="mt-2 text-xs text-amber-300/90">{card.subtleHint}</div> : null}
                      {card.errorText ? <div className="mt-2 text-xs text-rose-300">{card.errorText}</div> : null}
                    </button>
                  ))}
                </div>
                {showZoomHint ? <div className="mt-3 text-xs text-slate-400">Zoom in to reveal individual objects</div> : null}
              </div>
            </div>
          </aside>

          <div className="flex min-h-0 flex-col gap-4">
            <MapView
              baseLayer={baseLayer}
              activeOverlays={activeOverlays}
              time={activeTime}
              search={search}
              mapVersion={mapVersion}
              mode={mode}
              onToggleFullscreen={toggleFullscreen}
              onCountsChange={setActivityCounts}
              onActivityStatusChange={setActivityStatus}
              onViewportStateChange={setViewportState}
            />

            <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
              <div className="rounded-[28px] border border-slate-800/80 bg-slate-900/65 p-4 shadow-xl shadow-black/20 backdrop-blur">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="text-xs uppercase tracking-[0.3em] text-slate-500">Timeline</div>
                    <div className="mt-1 text-lg font-medium text-slate-100">{times[timeIndex]?.label} · {activeTime}</div>
                    <div className="mt-1 text-sm text-slate-400">Daily imagery selection for time-aware layers. Live activity updates independently.</div>
                  </div>
                  <div className="w-full max-w-xl">
                    <input
                      type="range"
                      min={0}
                      max={times.length - 1}
                      value={timeIndex}
                      onChange={(event) => {
                        setMode('normal');
                        setTimeIndex(Number(event.target.value));
                      }}
                      className="h-2 w-full cursor-pointer appearance-none rounded-full bg-slate-800 accent-cyan-400"
                    />
                    <div className="mt-2 flex justify-between text-[11px] uppercase tracking-wide text-slate-500">
                      {times.map((time, index) => (
                        <span key={time.value} className={index === timeIndex ? 'text-cyan-300' : ''}>{time.label}</span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-[28px] border border-slate-800/80 bg-slate-900/65 p-4 shadow-xl shadow-black/20 backdrop-blur">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs uppercase tracking-[0.3em] text-slate-500">Active legends</div>
                  <span className={`rounded-full px-3 py-1 text-xs ${mode === 'outdoor' ? 'bg-emerald-500/15 text-emerald-200' : mode === 'live-earth' ? 'bg-sky-500/15 text-sky-200' : 'bg-slate-800 text-slate-300'}`}>{mode === 'live-earth' ? 'Live Earth' : mode === 'outdoor' ? 'Outdoor tuned' : 'Manual'}</span>
                </div>
                {activeLegends.length === 0 ? (
                  <div className="mt-3 text-sm text-slate-400">No active overlays. Quiet little orbit.</div>
                ) : (
                  <div className="mt-3 space-y-3">
                    {activeLegends.map((legend) => (
                      <div key={legend.title} className="rounded-2xl border border-slate-800 bg-slate-950/50 p-3">
                        <div className="text-sm font-medium text-slate-100">{legend.title}</div>
                        <div className="mt-2 space-y-2">
                          {legend.items.map((item) => (
                            <div key={item.label} className="flex items-center gap-2 text-sm text-slate-300">
                              <span className="h-3 w-3 rounded-full" style={{ backgroundColor: item.color }} />
                              <span>{item.label}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </section>
      </div>
    </main>
  );
}
