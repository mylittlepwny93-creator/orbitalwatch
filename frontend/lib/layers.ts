export type LegendItem = {
  label: string;
  color: string;
};

export type LayerDefinition = {
  id: string;
  name: string;
  kind: 'base' | 'overlay' | 'markers' | 'activity';
  description: string;
  provider: 'NASA GIBS' | 'NASA FIRMS' | 'EONET' | 'OpenSky' | 'AIS';
  tilePath?: string;
  color?: string;
  defaultOn?: boolean;
  legend?: LegendItem[];
  timeMode?: 'daily' | 'static';
  maxNativeZoom?: number;
  opacity?: number;
  refreshMs?: number;
};

export const baseLayers: LayerDefinition[] = [
  {
    id: 'true-color',
    name: 'True color Earth',
    kind: 'base',
    description: 'MODIS true color imagery via NASA GIBS.',
    provider: 'NASA GIBS',
    tilePath: '/api/tiles/gibs/MODIS_Terra_CorrectedReflectance_TrueColor/{time}/{z}/{x}/{y}',
    timeMode: 'daily',
    maxNativeZoom: 9
  },
  {
    id: 'night-lights',
    name: 'Night lights',
    kind: 'base',
    description: 'Black Marble night lights for low-light global context.',
    provider: 'NASA GIBS',
    tilePath: '/api/tiles/gibs/BlackMarble_2016_01deg/{time}/{z}/{x}/{y}',
    timeMode: 'static',
    maxNativeZoom: 8
  }
];

export const overlayLayers: LayerDefinition[] = [
  {
    id: 'cloud-cover',
    name: 'Cloud coverage',
    kind: 'overlay',
    description: 'Cloud-top imagery overlay from NASA GIBS.',
    provider: 'NASA GIBS',
    tilePath: '/api/tiles/gibs/VIIRS_SNPP_Cloud_Top_Height_Night/{time}/{z}/{x}/{y}',
    defaultOn: false,
    timeMode: 'daily',
    maxNativeZoom: 7,
    opacity: 0.5,
    legend: [
      { label: 'Lower cloud top', color: '#67e8f9' },
      { label: 'Higher cloud top', color: '#1d4ed8' }
    ]
  },
  {
    id: 'wildfire-heat',
    name: 'Wildfire heat',
    kind: 'overlay',
    description: 'Thermal anomalies from NASA FIRMS.',
    provider: 'NASA FIRMS',
    tilePath: '/api/tiles/firms/{time}/{z}/{x}/{y}',
    defaultOn: true,
    timeMode: 'daily',
    maxNativeZoom: 9,
    opacity: 0.72,
    legend: [
      { label: 'Thermal anomaly', color: '#f97316' },
      { label: 'High confidence hotspot', color: '#ef4444' }
    ]
  },
  {
    id: 'storm-systems',
    name: 'Storm systems',
    kind: 'overlay',
    description: 'Global precipitation / storm visualization.',
    provider: 'NASA GIBS',
    tilePath: '/api/tiles/gibs/GPM_3IMERGHH_06_precipitation/{time}/{z}/{x}/{y}',
    defaultOn: false,
    timeMode: 'daily',
    maxNativeZoom: 8,
    opacity: 0.55,
    legend: [
      { label: 'Moderate precipitation', color: '#60a5fa' },
      { label: 'Heavy precipitation', color: '#7c3aed' }
    ]
  },
  {
    id: 'wildfire-markers',
    name: 'Wildfire markers',
    kind: 'markers',
    description: 'Active wildfire events as clickable markers.',
    provider: 'EONET',
    color: '#f97316',
    defaultOn: true,
    refreshMs: 120000,
    legend: [
      { label: 'Wildfire event cluster', color: '#fb923c' },
      { label: 'Single wildfire event', color: '#f97316' }
    ]
  },
  {
    id: 'aircraft',
    name: 'Aircraft',
    kind: 'activity',
    description: 'Live ADS-B aircraft positions.',
    provider: 'OpenSky',
    color: '#38bdf8',
    defaultOn: false,
    refreshMs: 15000,
    legend: [
      { label: 'Aircraft cluster', color: '#0ea5e9' },
      { label: 'Aircraft marker', color: '#38bdf8' }
    ]
  },
  {
    id: 'ships',
    name: 'Ships',
    kind: 'activity',
    description: 'AIS-ready ship positions.',
    provider: 'AIS',
    color: '#34d399',
    defaultOn: false,
    refreshMs: 12000,
    legend: [
      { label: 'Ship cluster', color: '#10b981' },
      { label: 'Ship marker', color: '#34d399' }
    ]
  }
];

export const sourceOptions = ['NASA GIBS', 'NASA FIRMS', 'EONET', 'OpenSky', 'AIS'] as const;
export type SourceOption = (typeof sourceOptions)[number];
