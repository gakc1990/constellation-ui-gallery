/*
 * Data helpers for the NearbyLocations component.
 *
 * Everything here talks to free, keyless OpenStreetMap services straight from the browser:
 *  - Nominatim turns a postal code into coordinates (fair use: max 1 request/second for all users together).
 *  - Overpass API finds the places of a provider around those coordinates (fair use: ~10,000 queries/day).
 *  - The map is drawn from standard OpenStreetMap raster tiles.
 * Results are cached in memory so that repeated searches do not hit the services again.
 */

export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
export const TILE_URL = 'https://tile.openstreetmap.org';
export const TILE_SIZE = 256;

export type ProviderKey = 'ups' | 'fedex' | 'dhl' | 'postoffice' | 'pharmacy' | 'custom' | 'other';
export type DistanceUnit = 'mi' | 'km';

export type GeoPoint = { lat: number; lon: number };

export type Origin = GeoPoint & { label: string };

export type NearbyLocation = GeoPoint & {
  id: string;
  name: string;
  address: string;
  openingHours?: string;
  phone?: string;
  website?: string;
  /** Distance from the origin, in kilometers */
  distanceKm: number;
};

/*
 * Each provider is a list of Overpass tag filters; a place matches if it matches any of them.
 * Exact tag values are used on purpose: they are answered from the Overpass index and stay fast,
 * where case-insensitive regular expressions on "name" can time out on the shared public server.
 */
export const PROVIDERS: Record<Exclude<ProviderKey, 'custom' | 'other'>, { label: string; filters: string[] }> = {
  ups: {
    label: 'UPS',
    filters: ['["brand"="The UPS Store"]', '["brand"="UPS"]', '["operator"="UPS"]', '["brand"="UPS Access Point"]'],
  },
  fedex: {
    label: 'FedEx',
    filters: ['["brand"="FedEx"]', '["brand"="FedEx Office"]', '["operator"="FedEx"]'],
  },
  dhl: {
    label: 'DHL',
    filters: ['["brand"="DHL"]', '["brand"="DHL Express"]', '["operator"="DHL"]'],
  },
  postoffice: {
    label: 'Post office',
    filters: ['["amenity"="post_office"]'],
  },
  pharmacy: {
    label: 'Pharmacy',
    filters: ['["amenity"="pharmacy"]'],
  },
};

/** Keep only characters that are safe inside an Overpass QL string literal */
export const sanitizeName = (name = '') =>
  name
    .replace(/[^\p{L}\p{N} &'.,-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

/** A raw author-supplied filter must look like one or more ["key"="value"] / ["key"] groups */
export const isValidTagFilter = (filter = '') =>
  /^(\[\s*"[^"\]]+"\s*(?:(=|!=|~)\s*"[^"\]]*"\s*)?\])+$/.test(filter.trim());

/** Overpass filters for a provider; custom/other search for an exact OpenStreetMap name or brand */
export const getProviderFilters = (key: ProviderKey, name?: string, customTagFilter?: string): string[] => {
  if (key === 'custom' && customTagFilter && isValidTagFilter(customTagFilter)) return [customTagFilter.trim()];
  if (key === 'custom' || key === 'other') {
    const clean = sanitizeName(name);
    if (!clean) return [];
    return [`["brand"="${clean}"]`, `["name"="${clean}"]`];
  }
  return PROVIDERS[key]?.filters ?? [];
};

export const buildOverpassQuery = (filters: string[], origin: GeoPoint, radiusMeters: number) => {
  const around = `(around:${Math.round(radiusMeters)},${origin.lat.toFixed(6)},${origin.lon.toFixed(6)})`;
  const parts = filters.map((f) => `nwr${f}${around};`).join('');
  return `[out:json][timeout:25];(${parts});out tags center 200;`;
};

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in kilometers */
export const haversineKm = (a: GeoPoint, b: GeoPoint) => {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
};

export const KM_PER_MILE = 1.609344;
export const toKm = (value: number, unit: DistanceUnit) => (unit === 'mi' ? value * KM_PER_MILE : value);
export const formatDistance = (km: number, unit: DistanceUnit) => {
  const value = unit === 'mi' ? km / KM_PER_MILE : km;
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`;
};

/** US zip codes need 5 digits (ZIP+4 accepted); other countries just need something postal-code-like */
export const normalizePostalCode = (value: string, countryCode: string) => {
  const v = (value || '').trim().toUpperCase();
  if (countryCode.toLowerCase() === 'us') {
    const m = /^(\d{5})(-?\d{4})?$/.exec(v);
    return m ? m[1] : null;
  }
  return /^[A-Z0-9][A-Z0-9 -]{1,9}$/.test(v) ? v : null;
};

type OsmElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: GeoPoint;
  tags?: Record<string, string>;
};

const formatAddress = (tags: Record<string, string>) => {
  if (tags['addr:full']) return tags['addr:full'];
  const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
  const cityLine = [tags['addr:city'], [tags['addr:state'], tags['addr:postcode']].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
  return [street, cityLine].filter(Boolean).join(', ');
};

/** Turn Overpass elements into locations sorted by distance, within the radius, capped at maxResults */
export const toLocations = (
  elements: OsmElement[],
  origin: GeoPoint,
  radiusKm: number,
  maxResults: number,
  fallbackName: string,
): NearbyLocation[] => {
  const seen = new Set<string>();
  return elements
    .map((el) => {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (lat === undefined || lon === undefined) return null;
      const tags = el.tags ?? {};
      return {
        id: `${el.type}/${el.id}`,
        name: tags.name || tags.brand || tags.operator || fallbackName,
        address: formatAddress(tags),
        openingHours: tags.opening_hours,
        phone: tags.phone || tags['contact:phone'],
        /* Map data is user-contributed: only keep plain web links */
        website: [tags.website, tags['contact:website']].find((u) => u && /^https?:\/\//i.test(u)),
        lat,
        lon,
        distanceKm: haversineKm(origin, { lat, lon }),
      } as NearbyLocation;
    })
    .filter((l): l is NearbyLocation => {
      if (!l || l.distanceKm > radiusKm) return false;
      /* The same shop is sometimes mapped both as a point and as a building outline */
      const key = `${l.name}|${l.lat.toFixed(4)}|${l.lon.toFixed(4)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, maxResults);
};

export class LookupError extends Error {
  code: 'notFound' | 'busy' | 'network';

  constructor(code: 'notFound' | 'busy' | 'network', message?: string) {
    super(message || code);
    this.code = code;
  }
}

const BUSY_STATUSES = [429, 502, 503, 504];
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });

/** fetch with one retry after a short pause when the shared server says it is busy */
const fetchWithRetry = async (url: string, init: RequestInit, retryDelayMs: number): Promise<Response> => {
  let attempt = 0;
  for (;;) {
    let response: Response | undefined;
    try {
      response = await fetch(url, init);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
    }
    if (response?.ok) return response;
    if (response && !BUSY_STATUSES.includes(response.status))
      throw new LookupError('network', `HTTP ${response.status}`);
    if (attempt >= 1) throw new LookupError(response ? 'busy' : 'network');
    attempt += 1;
    await wait(retryDelayMs, init.signal ?? undefined);
  }
};

const geocodeCache = new Map<string, Origin>();
const placesCache = new Map<string, OsmElement[]>();

/** For tests and Storybook */
export const clearCaches = () => {
  geocodeCache.clear();
  placesCache.clear();
};

export const geocodePostalCode = async (
  postalCode: string,
  countryCode: string,
  signal?: AbortSignal,
  retryDelayMs = 1500,
): Promise<Origin> => {
  const cacheKey = `${countryCode}|${postalCode}`;
  const cached = geocodeCache.get(cacheKey);
  if (cached) return cached;
  const params = new URLSearchParams({ postalcode: postalCode, format: 'jsonv2', limit: '1' });
  if (countryCode) params.set('countrycodes', countryCode.toLowerCase());
  const response = await fetchWithRetry(
    `${NOMINATIM_URL}?${params.toString()}`,
    { signal, headers: { Accept: 'application/json' } },
    retryDelayMs,
  );
  const data = (await response.json()) as Array<{ lat: string; lon: string; display_name?: string }>;
  if (!Array.isArray(data) || data.length === 0) throw new LookupError('notFound');
  const origin = { lat: Number(data[0].lat), lon: Number(data[0].lon), label: data[0].display_name || postalCode };
  geocodeCache.set(cacheKey, origin);
  return origin;
};

export const searchPlaces = async (
  query: string,
  overpassUrl: string,
  signal?: AbortSignal,
  retryDelayMs = 2000,
): Promise<OsmElement[]> => {
  const cacheKey = `${overpassUrl}|${query}`;
  const cached = placesCache.get(cacheKey);
  if (cached) return cached;
  /* A comma-separated list of endpoints is tried in order, so a busy public server can fall back to another one */
  const endpoints = (overpassUrl || OVERPASS_URL)
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^https:\/\//i.test(u));
  if (endpoints.length === 0) endpoints.push(OVERPASS_URL);
  let lastError: unknown = new LookupError('network');
  for (const endpoint of endpoints) {
    try {
      const response = await fetchWithRetry(
        endpoint,
        {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', Accept: 'application/json' },
          body: `data=${encodeURIComponent(query)}`,
        },
        retryDelayMs,
      );
      const data = (await response.json()) as { elements?: OsmElement[] };
      if (!Array.isArray(data?.elements)) throw new LookupError('busy');
      placesCache.set(cacheKey, data.elements);
      return data.elements;
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      /* Overpass reports overload as HTML/XML instead of JSON: treat that like "busy" */
      lastError = e instanceof LookupError ? e : new LookupError('busy');
    }
  }
  throw lastError;
};

/* ---------- Static web-mercator map (no map library needed) ---------- */

const project = (p: GeoPoint, zoom: number) => {
  const scale = TILE_SIZE * 2 ** zoom;
  const latRad = toRad(Math.max(-85.05, Math.min(85.05, p.lat)));
  return {
    x: ((p.lon + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale,
  };
};

export type MapTile = { key: string; src: string; left: number; top: number };
export type MapViewport = { zoom: number; tiles: MapTile[]; toPixel: (p: GeoPoint) => { x: number; y: number } };

/** Pick the highest zoom that fits every point (with padding) and list the tiles that cover the box */
export const computeViewport = (points: GeoPoint[], width: number, height: number, padding = 48): MapViewport => {
  let zoom = 16;
  for (; zoom > 2; zoom -= 1) {
    const px = points.map((p) => project(p, zoom));
    const spanX = Math.max(...px.map((p) => p.x)) - Math.min(...px.map((p) => p.x));
    const spanY = Math.max(...px.map((p) => p.y)) - Math.min(...px.map((p) => p.y));
    if (spanX <= width - 2 * padding && spanY <= height - 2 * padding) break;
  }
  const px = points.map((p) => project(p, zoom));
  const cx = (Math.max(...px.map((p) => p.x)) + Math.min(...px.map((p) => p.x))) / 2;
  const cy = (Math.max(...px.map((p) => p.y)) + Math.min(...px.map((p) => p.y))) / 2;
  const left = cx - width / 2;
  const top = cy - height / 2;
  const n = 2 ** zoom;
  const tiles: MapTile[] = [];
  for (let ty = Math.floor(top / TILE_SIZE); ty <= Math.floor((top + height - 1) / TILE_SIZE); ty += 1) {
    if (ty >= 0 && ty < n) {
      for (let tx = Math.floor(left / TILE_SIZE); tx <= Math.floor((left + width - 1) / TILE_SIZE); tx += 1) {
        const wrappedX = ((tx % n) + n) % n;
        tiles.push({
          key: `${zoom}/${tx}/${ty}`,
          src: `${TILE_URL}/${zoom}/${wrappedX}/${ty}.png`,
          left: Math.round(tx * TILE_SIZE - left),
          top: Math.round(ty * TILE_SIZE - top),
        });
      }
    }
  }
  return {
    zoom,
    tiles,
    toPixel: (p: GeoPoint) => {
      const q = project(p, zoom);
      return { x: q.x - left, y: q.y - top };
    },
  };
};

export const osmLink = (p: GeoPoint) =>
  `https://www.openstreetmap.org/?mlat=${p.lat.toFixed(6)}&mlon=${p.lon.toFixed(6)}#map=18/${p.lat.toFixed(6)}/${p.lon.toFixed(6)}`;
