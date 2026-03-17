import { getLiveShips } from '../services/ships.js';

export const providers = {
  gibs(layer: string, time: string, z: string, x: string, y: string) {
    return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${time}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
  },
  firms(z: string, x: string, y: string) {
    return `https://firms.modaps.eosdis.nasa.gov/mapserver/wmts/fires_viirs_snpp_rt/GoogleMapsCompatible_Level9/default/default/GoogleMapsCompatible_Level9/${z}/${y}/${x}.png`;
  },
  async wildfireEvents() {
    const response = await fetch('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&category=wildfires');
    if (!response.ok) {
      throw new Error(`Wildfire events upstream failed: ${response.status}`);
    }
    return response.json();
  },
  async aircraftStates(bounds?: { minLat: number; maxLat: number; minLon: number; maxLon: number }) {
    const url = new URL('https://opensky-network.org/api/states/all');
    if (bounds) {
      url.searchParams.set('lamin', String(bounds.minLat));
      url.searchParams.set('lomin', String(bounds.minLon));
      url.searchParams.set('lamax', String(bounds.maxLat));
      url.searchParams.set('lomax', String(bounds.maxLon));
    }

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'OrbitalWatch/0.1'
      }
    });
    if (!response.ok) {
      throw new Error(`Aircraft upstream failed: ${response.status}`);
    }
    return response.json();
  },
  async ships(bounds?: { minLat: number; maxLat: number; minLon: number; maxLon: number }) {
    return getLiveShips(bounds);
  }
};
