import type {
  EarthquakeEvent,
  MagnitudeClass,
  MmiEstimate,
  RawBmdEvent,
  UpazilaCentroid,
  UpazilaFeature,
  UpazilaGeoJson,
} from '../types/seismic';

// Bangladesh Meteorological Department HQ (Agargaon, Dhaka)
export const DHAKA_STATION = {
  name: 'BMD Agargaon Seismic Station',
  lat: 23.7798,
  lon: 90.3775,
};

const DIVISION_BY_PCOD_PREFIX: Record<string, string> = {
  '10': 'Barishal',
  '20': 'Chattogram',
  '30': 'Dhaka',
  '40': 'Khulna',
  '45': 'Mymensingh',
  '50': 'Rajshahi',
  '55': 'Rangpur',
  '60': 'Sylhet',
};

export function getDivisionName(pcod: string): string {
  const prefix = String(pcod ?? '').slice(0, 2);
  return DIVISION_BY_PCOD_PREFIX[prefix] ?? 'Bangladesh';
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function calculateBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function parseCoordString(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  const match = cleaned.match(/(-?\d+(?:\.\d+)?)\s*([NSEW])?/);
  if (!match) return null;
  let value = parseFloat(match[1]);
  if (!Number.isFinite(value)) return null;
  const hemi = match[2];
  if (hemi === 'S' || hemi === 'W') {
    value = -Math.abs(value);
  }
  return value;
}

export function formatDms(deg: number, isLat: boolean): string {
  const hemi = isLat ? (deg >= 0 ? 'N' : 'S') : deg >= 0 ? 'E' : 'W';
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const mFull = (abs - d) * 60;
  const m = Math.floor(mFull);
  const s = ((mFull - m) * 60).toFixed(1);
  return `${d}°${String(m).padStart(2, '0')}′${String(s).padStart(4, '0')}″ ${hemi}`;
}

export function classifyMagnitude(mag: number): MagnitudeClass {
  if (mag >= 7.0) return 'Major';
  if (mag >= 6.0) return 'Strong';
  if (mag >= 5.0) return 'Moderate';
  if (mag >= 4.0) return 'Light';
  if (mag >= 3.0) return 'Minor';
  return 'Micro';
}

export function getMagnitudeStyle(category: MagnitudeClass): {
  color: string;
  textLight: string;
  textDark: string;
  label: string;
} {
  switch (category) {
    case 'Major':
      return {
        color: '#991b1b',
        textLight: 'text-red-800',
        textDark: 'dark:text-red-300',
        label: 'Major (≥7.0)',
      };
    case 'Strong':
      return {
        color: '#dc2626',
        textLight: 'text-red-700',
        textDark: 'dark:text-red-400',
        label: 'Strong (6.0–6.9)',
      };
    case 'Moderate':
      return {
        color: '#ea580c',
        textLight: 'text-orange-700',
        textDark: 'dark:text-orange-400',
        label: 'Moderate (5.0–5.9)',
      };
    case 'Light':
      return {
        color: '#d97706',
        textLight: 'text-amber-700',
        textDark: 'dark:text-amber-400',
        label: 'Light (4.0–4.9)',
      };
    case 'Minor':
      return {
        color: '#0d9488',
        textLight: 'text-teal-700',
        textDark: 'dark:text-teal-400',
        label: 'Minor (3.0–3.9)',
      };
    case 'Micro':
    default:
      return {
        color: '#0284c7',
        textLight: 'text-sky-700',
        textDark: 'dark:text-sky-400',
        label: 'Micro (<3.0)',
      };
  }
}

export function inferTectonicProfile(lat: number, lon: number, mag: number): {
  zone: string;
  estimatedDepthKm: number;
} {
  // Regional seismotectonic context around Bengal Basin
  if (lon >= 92.2 && lat >= 20.0 && lat <= 26.5) {
    return {
      zone: 'Indo-Burman Fold Belt / Subduction Zone',
      estimatedDepthKm: mag >= 5.0 ? 45 : 32,
    };
  }
  if (lat >= 26.8 && lon <= 91.5) {
    return {
      zone: 'Himalayan Frontal Thrust (Main Boundary Thrust)',
      estimatedDepthKm: mag >= 5.5 ? 18 : 15,
    };
  }
  if (lat >= 25.0 && lat <= 26.6 && lon >= 90.0 && lon <= 92.8) {
    return {
      zone: 'Dauki Fault / Shillong Plateau Margin',
      estimatedDepthKm: 22,
    };
  }
  if (lat >= 20.5 && lat <= 26.6 && lon >= 88.0 && lon <= 92.7) {
    return {
      zone: 'Bengal Basin / Madhupur-Sylhet Intracrustal Zone',
      estimatedDepthKm: 14,
    };
  }
  if (lat > 28.5) {
    return {
      zone: 'Tibetan Plateau Crustal Extension Zone',
      estimatedDepthKm: 10,
    };
  }
  return {
    zone: 'Regional South-East Asian Plate Margin',
    estimatedDepthKm: 25,
  };
}

export function detectRegion(location: string, lat: number, lon: number): {
  regionGroup: string;
  isInsideBangladesh: boolean;
} {
  const lower = location.toLowerCase();

  const bdKeywords = [
    'bangladesh',
    'sylhet',
    'dhaka',
    'narsingdi',
    'rangpur',
    'dinajpur',
    'rangamati',
    'bandarban',
    'chittagong',
    'chattogram',
    'cox',
    'habiganj',
    'moulvibazar',
    'sunamganj',
    'netrokona',
    'mymensingh',
    'tangail',
    'gazipur',
    'narayanganj',
    'comilla',
    'cumilla',
    'brahmanbaria',
    'noakhali',
    'feni',
    'khulna',
    'satkhira',
    'jessore',
    'jashore',
    'rajshahi',
    'bogra',
    'bogura',
    'pabna',
    'kushtia',
    'barisal',
    'barishal',
    'panchagarh',
    'thakurgaon',
    'kurigram',
    'gaibandha',
    'lalmonirhat',
    'nilphamari',
    'sherpur',
    'jamalpur',
    'kishoreganj',
    'manikganj',
    'munshiganj',
    'faridpur',
    'madaripur',
    'shariatpur',
    'gopalganj',
    'khagrachari',
    'khagrachhari',
    'kaptai',
    'belaichari',
    'belaichhari',
    'juraichari',
    'barkal',
    'langadu',
    'baghaichari',
    'teknaf',
    'ramu',
    'srimangal',
    'sreemangal',
    'jaflong',
    'chhatak',
    'kanaighat',
    'jaintiapur',
    'shibpur',
    'dohaar',
    'dohar',
    'ghorashal',
    'madhabdi',
    'bairab',
    'bhairab',
    'balarhat',
    'badarganj',
    'phulbari',
    'dfo name', // Known BMD feed entry inside Bangladesh bbox
    'sadar',
  ];

  const foreignExplicit =
    lower.includes('myanmar') ||
    lower.includes('india') ||
    lower.includes('nepal') ||
    lower.includes('china') ||
    lower.includes('tibet') ||
    lower.includes('bhutan') ||
    lower.includes('manipur') ||
    lower.includes('mizoram') ||
    lower.includes('assam') ||
    lower.includes('meghalaya') ||
    lower.includes('tripura') ||
    lower.includes('sikkim') ||
    lower.includes('bengal') && lower.includes('west') ||
    lower.includes('arunachal') ||
    lower.includes('nagaland');

  if (lower.includes('myanmar')) return { regionGroup: 'Myanmar', isInsideBangladesh: false };
  if (lower.includes('nepal')) return { regionGroup: 'Nepal', isInsideBangladesh: false };
  if (lower.includes('tibet') || lower.includes('china')) return { regionGroup: 'Tibet / China', isInsideBangladesh: false };
  if (lower.includes('bhutan')) return { regionGroup: 'Bhutan', isInsideBangladesh: false };

  const inBdBbox = lat >= 20.67 && lat <= 26.64 && lon >= 88.01 && lon <= 92.68;
  const hasBdKeyword = bdKeywords.some((k) => lower.includes(k));

  if ((hasBdKeyword && !foreignExplicit) || (lower.includes('bangladesh') && !lower.includes('west bengal'))) {
    return { regionGroup: 'Bangladesh', isInsideBangladesh: true };
  }
  if (foreignExplicit || lower.includes('india')) {
    return { regionGroup: 'India', isInsideBangladesh: false };
  }
  if (inBdBbox) {
    return { regionGroup: 'Bangladesh', isInsideBangladesh: true };
  }
  return { regionGroup: 'Regional', isInsideBangladesh: false };
}

function parseBmdDateTimeBst(raw: string | undefined): {
  cleanBst: string;
  dateKey: string;
  monthKey: string;
  timestampMs: number;
  isoUtc: string;
} | null {
  if (!raw) return null;
  const match = raw.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match) return null;
  const [, y, m, d, hh, mm, ss] = match;
  const cleanBst = `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
  // BMD timestamps are Bangladesh Standard Time (UTC+06:00)
  const utcMs = Date.UTC(
    Number(y),
    Number(m) - 1,
    Number(d),
    Number(hh) - 6,
    Number(mm),
    Number(ss)
  );
  if (!Number.isFinite(utcMs)) return null;
  return {
    cleanBst,
    dateKey: `${y}-${m}-${d}`,
    monthKey: `${y}-${m}`,
    timestampMs: utcMs,
    isoUtc: new Date(utcMs).toISOString(),
  };
}

export function normalizeBmdEvents(rawList: RawBmdEvent[]): EarthquakeEvent[] {
  const seen = new Set<string>();
  const events: EarthquakeEvent[] = [];

  for (const row of rawList) {
    const id = String(row.file_id ?? '').trim();
    const mag = parseFloat(String(row.magnitude ?? '').trim());
    const lat = parseCoordString(row.latitude);
    const lon = parseCoordString(row.longitude);
    const parsedTime = parseBmdDateTimeBst(row.date_time);

    if (!id || !Number.isFinite(mag) || lat === null || lon === null || !parsedTime) {
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);

    const rawLoc = String(row.location ?? '').trim();
    const location =
      !rawLoc || rawLoc.toLowerCase() === 'dfo name'
        ? `Unlabeled Bulletin (${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E)`
        : rawLoc.replace(/\s+/g, ' ').replace(/,+/g, ', ').replace(/\s+,/g, ',');

    const calculatedDist = haversineKm(DHAKA_STATION.lat, DHAKA_STATION.lon, lat, lon);
    const parsedDist = parseFloat(String(row.distance ?? '').replace(/[^\d.]/g, ''));
    const distanceKm = Number.isFinite(parsedDist) && parsedDist > 0 ? Math.round(parsedDist) : Math.round(calculatedDist);

    const bearingDeg = calculateBearingDeg(DHAKA_STATION.lat, DHAKA_STATION.lon, lat, lon);
    const category = classifyMagnitude(mag);
    const { regionGroup, isInsideBangladesh } = detectRegion(location, lat, lon);
    const tectonic = inferTectonicProfile(lat, lon, mag);

    // Gutenberg-Richter seismic energy release: log10(E_joules) = 4.8 + 1.5 * M
    const energyJoules = Math.pow(10, 4.8 + 1.5 * mag);

    events.push({
      id,
      dateTimeBst: parsedTime.cleanBst,
      dateKey: parsedTime.dateKey,
      monthKey: parsedTime.monthKey,
      timestampMs: parsedTime.timestampMs,
      isoUtc: parsedTime.isoUtc,
      magnitude: mag,
      latitude: lat,
      longitude: lon,
      rawLatitude: String(row.latitude ?? '').trim(),
      rawLongitude: String(row.longitude ?? '').trim(),
      location,
      distanceKm,
      rawDistance: String(row.distance ?? '').trim() || `${distanceKm} KM`,
      direction: String(row.distance_direction ?? '').trim().toUpperCase() || compassFromBearing(bearingDeg),
      bearingDeg,
      category,
      rawCategory: String(row.category ?? '').trim(),
      regionGroup,
      isInsideBangladesh,
      dfoName: String(row.dfo_name ?? '').trim() || 'BMD Duty Officer',
      dfoDesignation: String(row.dfo_designation ?? '').trim() || 'Meteorologist',
      reportTime: String(row.report_time ?? '').trim() || '—',
      timeUp: String(row.timeUp ?? '').trim() || '—',
      energyJoules,
      estimatedDepthKm: tectonic.estimatedDepthKm,
      tectonicZone: tectonic.zone,
    });
  }

  // Sort newest first
  events.sort((a, b) => b.timestampMs - a.timestampMs);
  return events;
}

export function compassFromBearing(deg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(deg / 22.5) % 16];
}

export function formatEnergyTnt(joules: number): string {
  // 1 ton of TNT ≈ 4.184e9 Joules
  const tons = joules / 4.184e9;
  if (tons >= 1e6) return `${(tons / 1e6).toFixed(2)} Mt TNT`;
  if (tons >= 1e3) return `${(tons / 1e3).toFixed(1)} kt TNT`;
  if (tons >= 1) return `${tons.toFixed(1)} t TNT`;
  return `${(tons * 1000).toFixed(0)} kg TNT`;
}

export function formatJoulesScientific(joules: number): string {
  const exp = Math.floor(Math.log10(joules));
  const mantissa = joules / Math.pow(10, exp);
  return `${mantissa.toFixed(2)} × 10^${exp} J`;
}

/**
 * Computes approximate Modified Mercalli Intensity (MMI) using a standard
 * regional crustal attenuation relation (Bakun–Wentworth / Allen-adapted).
 */
export function calculateMmi(magnitude: number, epicentralDistKm: number, depthKm = 20): number {
  const hypocentral = Math.sqrt(epicentralDistKm * epicentralDistKm + depthKm * depthKm);
  const raw = 1.5 * magnitude - 3.05 * Math.log10(Math.max(10, hypocentral)) + 3.15;
  return Math.max(1, Math.min(10, raw));
}

export function describeMmi(mmiValue: number, isDark = false): MmiEstimate {
  const rounded = Math.max(1, Math.min(10, Math.round(mmiValue)));
  if (rounded >= 8) {
    return { value: mmiValue, roman: 'VIII+', label: 'Severe', color: '#7f1d1d', fillOpacity: 0.78, shaking: 'Heavy structural stress possible' };
  }
  if (rounded === 7) {
    return { value: mmiValue, roman: 'VII', label: 'Very Strong', color: '#b91c1c', fillOpacity: 0.72, shaking: 'Difficult to stand; minor damage' };
  }
  if (rounded === 6) {
    return { value: mmiValue, roman: 'VI', label: 'Strong', color: '#dc2626', fillOpacity: 0.64, shaking: 'Felt by all; heavy furniture moves' };
  }
  if (rounded === 5) {
    return { value: mmiValue, roman: 'V', label: 'Moderate', color: '#ea580c', fillOpacity: 0.56, shaking: 'Felt widely; light objects displaced' };
  }
  if (rounded === 4) {
    return { value: mmiValue, roman: 'IV', label: 'Light', color: '#f59e0b', fillOpacity: 0.46, shaking: 'Felt indoors; windows may rattle' };
  }
  if (rounded === 3) {
    return { value: mmiValue, roman: 'III', label: 'Weak', color: '#eab308', fillOpacity: 0.34, shaking: 'Noticeable indoors on upper floors' };
  }
  if (rounded === 2) {
    return { value: mmiValue, roman: 'II', label: 'Faint', color: isDark ? '#38bdf8' : '#0ea5e9', fillOpacity: 0.22, shaking: 'Felt by few people at rest' };
  }
  return {
    value: mmiValue,
    roman: 'I',
    label: 'Imperceptible',
    color: isDark ? '#1e293b' : '#cbd5e1',
    fillOpacity: isDark ? 0.28 : 0.2,
    shaking: 'Instrumentally recorded only',
  };
}

export function getCumulativeColor(count: number, maxCount: number, isDark = false): string {
  if (count <= 0 || maxCount <= 0) return isDark ? '#1e293b' : '#e2e8f0';
  const ratio = count / maxCount;
  if (ratio >= 0.85) return '#991b1b';
  if (ratio >= 0.68) return '#dc2626';
  if (ratio >= 0.5) return '#ea580c';
  if (ratio >= 0.34) return '#f59e0b';
  if (ratio >= 0.18) return '#38bdf8';
  return isDark ? '#1e3a5f' : '#bae6fd';
}

function ringCentroid(ring: number[][]): { lat: number; lon: number; count: number } {
  let latSum = 0;
  let lonSum = 0;
  let count = 0;
  for (const pt of ring) {
    if (pt && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
      lonSum += pt[0];
      latSum += pt[1];
      count += 1;
    }
  }
  return { lat: latSum, lon: lonSum, count };
}

export function extractUpazilaCentroids(geoJson: UpazilaGeoJson): UpazilaCentroid[] {
  const results: UpazilaCentroid[] = [];
  for (const feature of geoJson.features) {
    const geom = feature.geometry;
    if (!geom) continue;
    let totalLat = 0;
    let totalLon = 0;
    let totalCount = 0;

    if (geom.type === 'Polygon') {
      const outer = geom.coordinates[0] as number[][] | undefined;
      if (outer) {
        const c = ringCentroid(outer);
        totalLat += c.lat;
        totalLon += c.lon;
        totalCount += c.count;
      }
    } else if (geom.type === 'MultiPolygon') {
      const polys = geom.coordinates as number[][][][];
      for (const poly of polys) {
        const outer = poly[0];
        if (outer) {
          const c = ringCentroid(outer);
          totalLat += c.lat;
          totalLon += c.lon;
          totalCount += c.count;
        }
      }
    }

    if (totalCount > 0) {
      const pcod = String(feature.properties?.admin3Pcod ?? '');
      results.push({
        pcod,
        name: String(feature.properties?.admin3Name ?? 'Unknown Upazila'),
        division: getDivisionName(pcod),
        lat: totalLat / totalCount,
        lon: totalLon / totalCount,
      });
    }
  }
  return results;
}

export function enrichGeoJsonWithDivisions(geoJson: UpazilaGeoJson): UpazilaGeoJson {
  return {
    ...geoJson,
    features: geoJson.features.map((f: UpazilaFeature) => ({
      ...f,
      properties: {
        ...f.properties,
        divisionName: getDivisionName(f.properties.admin3Pcod),
      },
    })),
  };
}

export function buildCsvContent(events: EarthquakeEvent[]): string {
  const headers = [
    'File ID',
    'Date Time (BST)',
    'Date Time (UTC)',
    'Magnitude',
    'Category',
    'Location',
    'Region',
    'Latitude',
    'Longitude',
    'Distance from Dhaka (km)',
    'Direction',
    'Estimated Depth (km)',
    'Tectonic Zone',
    'Report Time',
    'Duty Officer',
  ];

  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = events.map((e) =>
    [
      e.id,
      e.dateTimeBst,
      e.isoUtc,
      e.magnitude.toFixed(1),
      e.category,
      e.location,
      e.regionGroup,
      e.latitude.toFixed(3),
      e.longitude.toFixed(3),
      e.distanceKm,
      e.direction,
      e.estimatedDepthKm,
      e.tectonicZone,
      e.reportTime,
      e.dfoName,
    ]
      .map(escape)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
