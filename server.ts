import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const BMD_FEED_BASE = 'https://mdass.bmd.gov.bd/siesdata/';
const UPAZILA_GEOJSON_URL = 'https://nlas.dls.gov.bd/assets/geojson/upazilaShape.json';
const USGS_EVENT_API = 'https://earthquake.usgs.gov/fdsnws/event/1/query';

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

let bmdCache: CacheEntry<unknown> | null = null;
let upazilaCache: CacheEntry<unknown> | null = null;
const usgsDepthCache = new Map<string, CacheEntry<unknown>>();

const BMD_TTL_MS = 5 * 60 * 1000;
const UPAZILA_TTL_MS = 24 * 60 * 60 * 1000;
const USGS_TTL_MS = 6 * 60 * 60 * 1000;

async function fetchJsonWithTimeout(url: string, timeoutMs = 15000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'BengalSeismicObservatory/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isAllowedUsgsUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' && parsed.hostname === 'earthquake.usgs.gov') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  // Proxy & cache BMD seismic bulletins
  app.get('/api/earthquakes', async (_req, res) => {
    const now = Date.now();
    if (bmdCache && now - bmdCache.fetchedAt < BMD_TTL_MS) {
      res.setHeader('X-Cache', 'HIT');
      res.json({
        source: BMD_FEED_BASE,
        fetchedAt: new Date(bmdCache.fetchedAt).toISOString(),
        data: bmdCache.data,
      });
      return;
    }

    try {
      const freshUrl = `${BMD_FEED_BASE}?v=${now}`;
      const raw = await fetchJsonWithTimeout(freshUrl, 12000);
      if (!Array.isArray(raw)) {
        throw new Error('Unexpected payload format from BMD feed');
      }
      bmdCache = { data: raw, fetchedAt: now };
      res.setHeader('X-Cache', 'MISS');
      res.json({
        source: BMD_FEED_BASE,
        fetchedAt: new Date(now).toISOString(),
        data: raw,
      });
    } catch (err) {
      if (bmdCache) {
        res.setHeader('X-Cache', 'STALE');
        res.json({
          source: BMD_FEED_BASE,
          fetchedAt: new Date(bmdCache.fetchedAt).toISOString(),
          stale: true,
          data: bmdCache.data,
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to fetch earthquake feed';
      res.status(502).json({ error: message });
    }
  });

  // Proxy & cache Bangladesh upazila GeoJSON boundaries
  app.get('/api/upazilas', async (_req, res) => {
    const now = Date.now();
    if (upazilaCache && now - upazilaCache.fetchedAt < UPAZILA_TTL_MS) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Cache', 'HIT');
      res.json(upazilaCache.data);
      return;
    }

    try {
      const raw = await fetchJsonWithTimeout(UPAZILA_GEOJSON_URL, 20000);
      if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { features?: unknown }).features)) {
        throw new Error('Invalid GeoJSON payload from upazila source');
      }
      upazilaCache = { data: raw, fetchedAt: now };
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Cache', 'MISS');
      res.json(raw);
    } catch (err) {
      if (upazilaCache) {
        res.setHeader('X-Cache', 'STALE');
        res.json(upazilaCache.data);
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to fetch upazila GeoJSON';
      res.status(502).json({ error: message });
    }
  });

  // Cross-match an earthquake against USGS ComCat for observed focal depth (km)
  app.get('/api/event-depth', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const mag = Number(req.query.mag);
    const timeMs = Number(req.query.timeMs);

    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lon) ||
      lon < -180 ||
      lon > 180 ||
      !Number.isFinite(mag) ||
      mag < 0 ||
      mag > 10 ||
      !Number.isFinite(timeMs) ||
      timeMs < 946684800000 || // 2000-01-01
      timeMs > Date.now() + 86400000 * 7
    ) {
      res.status(400).json({ error: 'Invalid query parameters' });
      return;
    }

    const cacheKey = `${lat.toFixed(2)}_${lon.toFixed(2)}_${Math.floor(timeMs / 600000)}`;
    const now = Date.now();
    const cached = usgsDepthCache.get(cacheKey);
    if (cached && now - cached.fetchedAt < USGS_TTL_MS) {
      res.json(cached.data);
      return;
    }

    // Search ±45 minutes around UTC origin time within ±2.0 deg bounding box
    const startIso = new Date(timeMs - 45 * 60 * 1000).toISOString();
    const endIso = new Date(timeMs + 45 * 60 * 1000).toISOString();

    const params = new URLSearchParams({
      format: 'geojson',
      starttime: startIso,
      endtime: endIso,
      minlatitude: String(Math.max(-90, lat - 2.0)),
      maxlatitude: String(Math.min(90, lat + 2.0)),
      minlongitude: String(Math.max(-180, lon - 2.0)),
      maxlongitude: String(Math.min(180, lon + 2.0)),
      minmagnitude: String(Math.max(0, mag - 1.5)),
    });

    try {
      const payload = (await fetchJsonWithTimeout(`${USGS_EVENT_API}?${params.toString()}`, 8000)) as {
        features?: Array<{
          id?: string;
          properties?: {
            mag?: number;
            place?: string;
            time?: number;
            url?: string;
            felt?: number | null;
            mmi?: number | null;
            cdi?: number | null;
            alert?: string | null;
            nst?: number | null;
            rms?: number | null;
            gap?: number | null;
            magType?: string | null;
          };
          geometry?: {
            coordinates?: [number, number, number];
          };
        }>;
      };

      const features = Array.isArray(payload?.features) ? payload.features : [];
      let bestMatch: (typeof features)[number] | null = null;
      let bestScore = Infinity;

      for (const f of features) {
        const coords = f.geometry?.coordinates;
        const fTime = f.properties?.time;
        if (!coords || coords.length < 3 || typeof fTime !== 'number') continue;
        const distKm = haversineKm(lat, lon, coords[1], coords[0]);
        const timeDiffMin = Math.abs(fTime - timeMs) / 60000;
        const magDiff = Math.abs((f.properties?.mag ?? mag) - mag);
        const score = distKm + timeDiffMin * 6 + magDiff * 35;
        if (distKm <= 160 && timeDiffMin <= 30 && score < bestScore) {
          bestScore = score;
          bestMatch = f;
        }
      }

      const result = bestMatch && bestMatch.geometry?.coordinates
        ? {
            matched: true,
            source: 'USGS ComCat',
            usgsId: bestMatch.id ?? null,
            depthKm: Number(bestMatch.geometry.coordinates[2].toFixed(1)),
            usgsMag: bestMatch.properties?.mag ?? null,
            magType: bestMatch.properties?.magType ?? null,
            place: bestMatch.properties?.place ?? null,
            url: isAllowedUsgsUrl(bestMatch.properties?.url),
            feltReports: bestMatch.properties?.felt ?? null,
            reportedMmi: bestMatch.properties?.mmi ?? null,
            cdi: bestMatch.properties?.cdi ?? null,
            alert: bestMatch.properties?.alert ?? null,
            stations: bestMatch.properties?.nst ?? null,
            rms: bestMatch.properties?.rms ?? null,
            azimuthalGap: bestMatch.properties?.gap ?? null,
            offsetKm: Number(
              haversineKm(lat, lon, bestMatch.geometry.coordinates[1], bestMatch.geometry.coordinates[0]).toFixed(1)
            ),
          }
        : {
            matched: false,
            source: 'Tectonic Model Estimate',
          };

      // Keep cache bounded
      if (usgsDepthCache.size > 400) {
        const oldestKey = usgsDepthCache.keys().next().value;
        if (oldestKey) usgsDepthCache.delete(oldestKey);
      }
      usgsDepthCache.set(cacheKey, { data: result, fetchedAt: now });
      res.json(result);
    } catch {
      res.json({
        matched: false,
        source: 'Tectonic Model Estimate',
      });
    }
  });

  const publicPath = path.resolve(__dirname, 'public');
  const distPath = path.resolve(__dirname, 'dist');
  const staticRoot = process.env.NODE_ENV === 'production' ? distPath : publicPath;

  app.use(express.static(staticRoot));
  app.get('*', (_req, res) => {
    const htmlFile = process.env.NODE_ENV === 'production'
      ? path.join(distPath, 'index.html')
      : path.resolve(__dirname, 'index.html');
    res.sendFile(htmlFile);
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bengal Seismic Observatory (HTML + jQuery) running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
