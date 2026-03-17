type Bounds = {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
};

type ConnectionState = 'connected' | 'reconnecting' | 'disconnected';

type ShipRecord = {
  id: string;
  mmsi: string;
  name: string | null;
  type: string | null;
  lat: number;
  lon: number;
  speed: number | null;
  heading: number | null;
  updatedAt: string;
  source: string;
};

type ShipProviderStatus = {
  provider_name: string;
  connection_state: ConnectionState;
  last_message_timestamp: string | null;
  last_error: string | null;
  uptime_since_connection: string | null;
  reconnect_count: number;
  messages_received: number;
  vessels_currently_tracked: number;
  configured: boolean;
};

type AisStreamEnvelope = {
  MessageType?: string;
  MetaData?: {
    MMSI?: number | string;
    ShipName?: string;
    latitude?: number;
    longitude?: number;
  };
  Message?: {
    PositionReport?: {
      UserID?: number | string;
      Latitude?: number;
      Longitude?: number;
      Sog?: number;
      Cog?: number;
      TrueHeading?: number;
      ShipType?: number | string;
    };
    StandardClassBPositionReport?: {
      UserID?: number | string;
      Latitude?: number;
      Longitude?: number;
      Sog?: number;
      Cog?: number;
      TrueHeading?: number;
      ShipType?: number | string;
    };
    ExtendedClassBPositionReport?: {
      UserID?: number | string;
      Latitude?: number;
      Longitude?: number;
      Sog?: number;
      Cog?: number;
      TrueHeading?: number;
      Name?: string;
      Type?: number | string;
      ShipType?: number | string;
    };
  };
};

const AISSTREAM_URL = 'wss://stream.aisstream.io/v0/stream';
const SHIP_TTL_MS = 15 * 60 * 1000;
const RECONNECT_DELAY_MS = 5000;
const SUBSCRIPTION_MIN_INTERVAL_MS = 10_000;
const MAX_STORE_SIZE = 25_000;
const BOUNDS_PADDING_DEGREES = 2.5;
const MAX_RETURNED_SHIPS = 1500;
const GLOBAL_FALLBACK_BOUNDS: Bounds = { minLon: -180, minLat: -85, maxLon: 180, maxLat: 85 };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function expandBounds(bounds?: Bounds): Bounds {
  if (!bounds) return GLOBAL_FALLBACK_BOUNDS;
  return {
    minLon: clamp(bounds.minLon - BOUNDS_PADDING_DEGREES, -180, 180),
    minLat: clamp(bounds.minLat - BOUNDS_PADDING_DEGREES, -85, 85),
    maxLon: clamp(bounds.maxLon + BOUNDS_PADDING_DEGREES, -180, 180),
    maxLat: clamp(bounds.maxLat + BOUNDS_PADDING_DEGREES, -85, 85)
  };
}

function withinBounds(lat: number, lon: number, bounds: Bounds) {
  return lon >= bounds.minLon && lon <= bounds.maxLon && lat >= bounds.minLat && lat <= bounds.maxLat;
}

function distanceScore(lat: number, lon: number, bounds: Bounds) {
  const centerLon = (bounds.minLon + bounds.maxLon) / 2;
  const centerLat = (bounds.minLat + bounds.maxLat) / 2;
  const lonDelta = lon - centerLon;
  const latDelta = lat - centerLat;
  return (lonDelta * lonDelta) + (latDelta * latDelta);
}

function boundsKey(bounds: Bounds) {
  return [bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon].map((value) => value.toFixed(2)).join(':');
}

function aisTypeToCategory(value: number) {
  if (value >= 20 && value < 30) return 'Military';
  if (value >= 30 && value < 40) return 'Fishing';
  if (value >= 36 && value < 38) return 'Pleasure craft';
  if (value >= 60 && value < 70) return 'Passenger';
  if (value >= 70 && value < 80) return 'Cargo';
  if (value >= 80 && value < 90) return 'Tanker';
  return 'Unknown';
}

function normalizeShipType(value: unknown) {
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value);
    if (!Number.isNaN(numeric)) return aisTypeToCategory(numeric);
    return value.trim();
  }
  if (typeof value === 'number') {
    return aisTypeToCategory(value);
  }
  return 'Unknown';
}

function parseEnvelope(payload: string): ShipRecord | null {
  const message = JSON.parse(payload) as AisStreamEnvelope;
  const report = message.Message?.PositionReport ?? message.Message?.StandardClassBPositionReport ?? message.Message?.ExtendedClassBPositionReport;
  if (!report) return null;

  const mmsi = String(report.UserID ?? message.MetaData?.MMSI ?? '').trim();
  const lat = report.Latitude ?? message.MetaData?.latitude;
  const lon = report.Longitude ?? message.MetaData?.longitude;
  if (!mmsi || typeof lat !== 'number' || typeof lon !== 'number') return null;

  const shipName: string = typeof message.MetaData?.ShipName === 'string'
    ? message.MetaData.ShipName
    : typeof (report as { Name?: unknown }).Name === 'string'
      ? (report as { Name?: string }).Name ?? ''
      : '';

  const shipType = (report as { Type?: unknown; ShipType?: unknown }).Type ?? (report as { ShipType?: unknown }).ShipType;

  return {
    id: mmsi,
    mmsi,
    name: shipName.trim() || null,
    type: normalizeShipType(shipType),
    lat,
    lon,
    speed: typeof report.Sog === 'number' ? report.Sog : null,
    heading: typeof report.TrueHeading === 'number' ? report.TrueHeading : typeof report.Cog === 'number' ? report.Cog : null,
    updatedAt: new Date().toISOString(),
    source: 'AISStream'
  };
}

class AisShipStreamService {
  private vessels = new Map<string, ShipRecord>();
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSubscribedBoundsKey: string | null = null;
  private lastSubscribedAt = 0;
  private activeBounds: Bounds = GLOBAL_FALLBACK_BOUNDS;
  private started = false;
  private connectionState: ConnectionState = 'disconnected';
  private connectedAt: number | null = null;
  private lastMessageAt: string | null = null;
  private lastError: string | null = null;
  private reconnectCount = 0;
  private messagesReceived = 0;

  private get apiKey() {
    return process.env.AISSTREAM_API_KEY?.trim() || '';
  }

  private log(event: string, extra: Record<string, unknown> = {}) {
    console.log('[ships][aisstream]', JSON.stringify({
      event,
      connection_state: this.connectionState,
      reconnect_count: this.reconnectCount,
      messages_received: this.messagesReceived,
      vessels_currently_tracked: this.vessels.size,
      last_message_timestamp: this.lastMessageAt,
      ...extra
    }));
  }

  private setConnectionState(state: ConnectionState) {
    this.connectionState = state;
    if (state !== 'connected') this.connectedAt = null;
  }

  private prune() {
    const cutoff = Date.now() - SHIP_TTL_MS;
    for (const [key, vessel] of this.vessels.entries()) {
      if (new Date(vessel.updatedAt).getTime() < cutoff) this.vessels.delete(key);
    }

    if (this.vessels.size > MAX_STORE_SIZE) {
      const oldest = [...this.vessels.values()]
        .sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime())
        .slice(0, this.vessels.size - MAX_STORE_SIZE);
      for (const vessel of oldest) this.vessels.delete(vessel.id);
    }
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(reason?: string) {
    if (!this.apiKey || this.reconnectTimer) return;
    this.reconnectCount += 1;
    this.lastError = reason ?? this.lastError;
    this.setConnectionState('reconnecting');
    this.log('reconnect_scheduled', { reason: reason ?? null });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, RECONNECT_DELAY_MS);
  }

  private async connect() {
    if (!this.apiKey) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) return;

    this.clearReconnectTimer();
    this.setConnectionState('reconnecting');
    this.log('connecting', { bounds: this.activeBounds });

    const socket = new WebSocket(AISSTREAM_URL);
    this.socket = socket;

    socket.addEventListener('open', () => {
      const subscription = {
        APIKey: this.apiKey,
        BoundingBoxes: [
          [
            [this.activeBounds.minLat, this.activeBounds.minLon],
            [this.activeBounds.maxLat, this.activeBounds.maxLon]
          ]
        ],
        FilterMessageTypes: ['PositionReport', 'StandardClassBPositionReport', 'ExtendedClassBPositionReport']
      };
      socket.send(JSON.stringify(subscription));
      this.lastSubscribedBoundsKey = boundsKey(this.activeBounds);
      this.lastSubscribedAt = Date.now();
      this.lastError = null;
      this.connectedAt = Date.now();
      this.setConnectionState('connected');
      this.log('connected');
    });

    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      try {
        const vessel = parseEnvelope(event.data);
        this.messagesReceived += 1;
        this.lastMessageAt = new Date().toISOString();
        if (!vessel) return;
        if (!withinBounds(vessel.lat, vessel.lon, this.activeBounds)) return;
        this.vessels.set(vessel.id, vessel);
        if (this.messagesReceived % 250 === 0) this.log('stream_metrics');
        if (this.vessels.size % 250 === 0) this.prune();
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : 'Malformed AISStream payload';
      }
    });

    socket.addEventListener('close', () => {
      if (this.socket === socket) this.socket = null;
      this.setConnectionState('disconnected');
      this.scheduleReconnect('WebSocket closed');
    });

    socket.addEventListener('error', () => {
      this.lastError = 'WebSocket error';
      if (this.socket === socket) this.socket = null;
      this.setConnectionState('disconnected');
      this.scheduleReconnect('WebSocket error');
    });
  }

  private async ensureSubscription(bounds?: Bounds) {
    if (!this.apiKey) return;
    const expanded = expandBounds(bounds);
    const nextKey = boundsKey(expanded);
    this.activeBounds = expanded;

    if (!this.started) {
      this.started = true;
      await this.connect();
      return;
    }

    const readyState = this.socket?.readyState;
    const enoughTimePassed = Date.now() - this.lastSubscribedAt >= SUBSCRIPTION_MIN_INTERVAL_MS;
    if (this.lastSubscribedBoundsKey === nextKey) return;

    if (readyState === WebSocket.OPEN && enoughTimePassed) {
      this.lastError = 'Viewport changed, refreshing subscription';
      this.socket?.close();
      return;
    }

    if (!this.socket || readyState === WebSocket.CLOSED) {
      await this.connect();
    }
  }

  async getShips(bounds?: Bounds) {
    await this.ensureSubscription(bounds);
    this.prune();

    if (!this.apiKey) {
      return { ships: [] as ShipRecord[], source: 'AISStream', configured: false };
    }

    const filterBounds = bounds ? expandBounds(bounds) : this.activeBounds;
    const ships = [...this.vessels.values()]
      .filter((ship) => withinBounds(ship.lat, ship.lon, filterBounds))
      .sort((a, b) => distanceScore(a.lat, a.lon, filterBounds) - distanceScore(b.lat, b.lon, filterBounds))
      .slice(0, MAX_RETURNED_SHIPS);
    return {
      ships,
      source: 'AISStream',
      configured: true
    };
  }

  getStatus(): ShipProviderStatus {
    this.prune();
    return {
      provider_name: 'AISStream',
      connection_state: this.apiKey ? this.connectionState : 'disconnected',
      last_message_timestamp: this.lastMessageAt,
      last_error: this.apiKey ? this.lastError : 'AISSTREAM_API_KEY missing',
      uptime_since_connection: this.connectedAt ? new Date(this.connectedAt).toISOString() : null,
      reconnect_count: this.reconnectCount,
      messages_received: this.messagesReceived,
      vessels_currently_tracked: this.vessels.size,
      configured: Boolean(this.apiKey)
    };
  }
}

const aisShipStreamService = new AisShipStreamService();

export async function getLiveShips(bounds?: Bounds) {
  return aisShipStreamService.getShips(bounds);
}

export function getShipProviderStatus() {
  return aisShipStreamService.getStatus();
}

export type { ShipRecord, ShipProviderStatus };
