export interface RawBmdEvent {
  file_id?: string;
  timeUp?: string;
  date_time?: string;
  magnitude?: string;
  latitude?: string;
  longitude?: string;
  location?: string;
  distance?: string;
  distance_direction?: string;
  category?: string;
  dfo_name?: string;
  dfo_designation?: string;
  report_time?: string;
}

export type MagnitudeClass = 'Micro' | 'Minor' | 'Light' | 'Moderate' | 'Strong' | 'Major';

export interface EarthquakeEvent {
  id: string;
  dateTimeBst: string;
  dateKey: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  timestampMs: number; // UTC epoch ms (assuming BMD date_time is BST = UTC+6)
  isoUtc: string;
  magnitude: number;
  latitude: number;
  longitude: number;
  rawLatitude: string;
  rawLongitude: string;
  location: string;
  distanceKm: number;
  rawDistance: string;
  direction: string;
  bearingDeg: number;
  category: MagnitudeClass;
  rawCategory: string;
  regionGroup: string;
  isInsideBangladesh: boolean;
  dfoName: string;
  dfoDesignation: string;
  reportTime: string;
  timeUp: string;
  energyJoules: number;
  estimatedDepthKm: number;
  tectonicZone: string;
}

export interface UpazilaProperties {
  admin3Pcod: string;
  admin3Name: string;
  divisionName?: string;
}

export interface UpazilaFeature {
  type: 'Feature';
  properties: UpazilaProperties;
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
}

export interface UpazilaGeoJson {
  type: 'FeatureCollection';
  features: UpazilaFeature[];
}

export interface UpazilaCentroid {
  pcod: string;
  name: string;
  division: string;
  lat: number;
  lon: number;
}

export interface MmiEstimate {
  value: number;
  roman: string;
  label: string;
  color: string;
  fillOpacity: number;
  shaking: string;
}

export interface DepthAnalysisResult {
  matched: boolean;
  source: string;
  usgsId?: string | null;
  depthKm?: number;
  usgsMag?: number | null;
  magType?: string | null;
  place?: string | null;
  url?: string | null;
  feltReports?: number | null;
  reportedMmi?: number | null;
  cdi?: number | null;
  alert?: string | null;
  stations?: number | null;
  rms?: number | null;
  azimuthalGap?: number | null;
  offsetKm?: number;
}
