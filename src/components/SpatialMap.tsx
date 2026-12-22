import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { EarthquakeEvent, UpazilaCentroid, UpazilaGeoJson } from '../types/seismic';
import {
  DHAKA_STATION,
  calculateMmi,
  describeMmi,
  getCumulativeColor,
  getMagnitudeStyle,
  haversineKm,
} from '../utils/seismic';

interface SpatialMapProps {
  events: EarthquakeEvent[];
  upazilas: UpazilaGeoJson | null;
  upazilaCentroids: UpazilaCentroid[];
  activeEvent: EarthquakeEvent | null;
  onSelectEvent: (ev: EarthquakeEvent) => void;
  onOpenDetail: (ev: EarthquakeEvent) => void;
  isDark: boolean;
  isPlaying: boolean;
  onTogglePlay: () => void;
  playbackIndex: number;
  onChangePlaybackIndex: (index: number) => void;
  chronologicalEvents: EarthquakeEvent[];
  focusTrigger: number;
}

type ChoroplethMode = 'impact' | 'cumulative';

export default function SpatialMap({
  events,
  upazilas,
  upazilaCentroids,
  activeEvent,
  onSelectEvent,
  onOpenDetail,
  isDark,
  isPlaying,
  onTogglePlay,
  playbackIndex,
  onChangePlaybackIndex,
  chronologicalEvents,
  focusTrigger,
}: SpatialMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const upazilaLayerRef = useRef<L.GeoJSON | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const upazilaCanvasRendererRef = useRef<L.Canvas | null>(null);

  const [choroplethMode, setChoroplethMode] = useState<ChoroplethMode>('impact');
  const [showUpazilas, setShowUpazilas] = useState(true);
  const [showEpicenters, setShowEpicenters] = useState(true);
  const [showWaves, setShowWaves] = useState(true);
  const [showStationLine, setShowStationLine] = useState(true);
  const [showCumulativeTrail, setShowCumulativeTrail] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [selectedUpazila, setSelectedUpazila] = useState<UpazilaCentroid | null>(null);

  // Build quick centroid lookup by P-code
  const centroidMap = useMemo(() => {
    const map = new Map<string, UpazilaCentroid>();
    for (const c of upazilaCentroids) {
      map.set(c.pcod, c);
    }
    return map;
  }, [upazilaCentroids]);

  // Precompute cumulative felt counts (MMI >= 3.0) per upazila for current filtered events
  const { cumulativeCounts, maxCumulativeCount } = useMemo(() => {
    const counts = new Map<string, number>();
    let max = 0;
    if (upazilaCentroids.length === 0 || events.length === 0) {
      return { cumulativeCounts: counts, maxCumulativeCount: 0 };
    }
    for (const u of upazilaCentroids) {
      let c = 0;
      for (const ev of events) {
        const dist = haversineKm(ev.latitude, ev.longitude, u.lat, u.lon);
        const mmi = calculateMmi(ev.magnitude, dist, ev.estimatedDepthKm);
        if (mmi >= 3.0) c += 1;
      }
      counts.set(u.pcod, c);
      if (c > max) max = c;
    }
    return { cumulativeCounts: counts, maxCumulativeCount: max };
  }, [upazilaCentroids, events]);

  // Compute felt count for active event (number of upazilas experiencing MMI >= 3)
  const activeImpactStats = useMemo(() => {
    if (!activeEvent || upazilaCentroids.length === 0) {
      return { feltCount: 0, maxMmi: 1, strongestUpazila: null as string | null };
    }
    let feltCount = 0;
    let maxMmi = 1;
    let strongestUpazila: string | null = null;
    for (const u of upazilaCentroids) {
      const dist = haversineKm(activeEvent.latitude, activeEvent.longitude, u.lat, u.lon);
      const mmi = calculateMmi(activeEvent.magnitude, dist, activeEvent.estimatedDepthKm);
      if (mmi >= 3.0) feltCount += 1;
      if (mmi > maxMmi) {
        maxMmi = mmi;
        strongestUpazila = u.name;
      }
    }
    return { feltCount, maxMmi, strongestUpazila };
  }, [activeEvent, upazilaCentroids]);

  // Playback timer
  useEffect(() => {
    if (!isPlaying || chronologicalEvents.length === 0) return;
    const intervalMs = Math.round(1400 / playbackSpeed);
    const id = window.setInterval(() => {
      const next = playbackIndex + 1;
      if (next >= chronologicalEvents.length) {
        onTogglePlay();
        return;
      }
      onChangePlaybackIndex(next);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, playbackSpeed, playbackIndex, chronologicalEvents.length, onChangePlaybackIndex, onTogglePlay]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [23.8, 90.4],
      zoom: 7,
      minZoom: 4,
      maxZoom: 12,
      preferCanvas: true,
      zoomControl: true,
    });

    const upazilaPane = map.createPane('upazilaPane');
    upazilaPane.style.zIndex = '350';
    upazilaCanvasRendererRef.current = L.canvas({ pane: 'upazilaPane', padding: 0.3 });
    markersLayerRef.current = L.layerGroup().addTo(map);
    overlayLayerRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      upazilaLayerRef.current = null;
      markersLayerRef.current = null;
      overlayLayerRef.current = null;
    };
  }, []);

  // Update basemap tile layer when theme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const url = isDark
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';

    tileLayerRef.current = L.tileLayer(url, {
      subdomains: 'abcd',
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [isDark]);

  // Build / restyle Bangladesh Upazila GeoJSON layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !upazilas) return;

    if (upazilaLayerRef.current) {
      map.removeLayer(upazilaLayerRef.current);
      upazilaLayerRef.current = null;
    }

    if (!showUpazilas) return;

    const styleFeature = (feature: GeoJSON.Feature | undefined): L.PathOptions => {
      const pcod = String(feature?.properties?.admin3Pcod ?? '');
      const centroid = centroidMap.get(pcod);
      const renderer = upazilaCanvasRendererRef.current ?? undefined;

      if (choroplethMode === 'cumulative') {
        const count = cumulativeCounts.get(pcod) ?? 0;
        return {
          renderer,
          pane: 'upazilaPane',
          fillColor: getCumulativeColor(count, maxCumulativeCount, isDark),
          fillOpacity: count > 0 ? 0.56 : isDark ? 0.25 : 0.22,
          color: isDark ? '#334155' : '#94a3b8',
          weight: 0.6,
        };
      }

      // Impact mode for active event
      if (activeEvent && centroid) {
        const dist = haversineKm(activeEvent.latitude, activeEvent.longitude, centroid.lat, centroid.lon);
        const mmi = calculateMmi(activeEvent.magnitude, dist, activeEvent.estimatedDepthKm);
        const info = describeMmi(mmi, isDark);
        return {
          renderer,
          pane: 'upazilaPane',
          fillColor: info.color,
          fillOpacity: info.fillOpacity,
          color: isDark ? 'rgba(148,163,184,0.35)' : 'rgba(71,85,105,0.35)',
          weight: 0.55,
        };
      }

      return {
        renderer,
        pane: 'upazilaPane',
        fillColor: isDark ? '#1e293b' : '#cbd5e1',
        fillOpacity: 0.25,
        color: isDark ? '#334155' : '#94a3b8',
        weight: 0.5,
      };
    };

    const layer = L.geoJSON(upazilas as unknown as GeoJSON.GeoJsonObject, {
      style: styleFeature,
      onEachFeature: (feature, fLayer) => {
        const pcod = String(feature.properties?.admin3Pcod ?? '');
        const name = String(feature.properties?.admin3Name ?? 'Upazila');
        const centroid = centroidMap.get(pcod);

        // Safe DOM-node tooltip builder (no raw HTML injection)
        fLayer.bindTooltip(
          () => {
            const box = document.createElement('div');
            const title = document.createElement('div');
            title.style.fontWeight = '600';
            title.textContent = name;
            box.appendChild(title);

            const sub = document.createElement('div');
            sub.style.opacity = '0.75';
            sub.style.fontSize = '11px';
            sub.textContent = `${centroid?.division ?? 'Bangladesh'} · Code ${pcod}`;
            box.appendChild(sub);

            if (choroplethMode === 'cumulative') {
              const count = cumulativeCounts.get(pcod) ?? 0;
              const stat = document.createElement('div');
              stat.style.marginTop = '3px';
              stat.style.fontFamily = 'JetBrains Mono, monospace';
              stat.style.fontSize = '11px';
              stat.textContent = `Felt events (MMI ≥ III): ${count}`;
              box.appendChild(stat);
            } else if (activeEvent && centroid) {
              const dist = haversineKm(activeEvent.latitude, activeEvent.longitude, centroid.lat, centroid.lon);
              const mmi = calculateMmi(activeEvent.magnitude, dist, activeEvent.estimatedDepthKm);
              const desc = describeMmi(mmi, isDark);
              const stat = document.createElement('div');
              stat.style.marginTop = '3px';
              stat.style.fontFamily = 'JetBrains Mono, monospace';
              stat.style.fontSize = '11px';
              stat.textContent = `MMI ${desc.roman} (${desc.label}) · ${Math.round(dist)} km`;
              box.appendChild(stat);
            }
            return box;
          },
          {
            sticky: true,
            className: 'observatory-tooltip',
          }
        );

        fLayer.on({
          click: () => {
            if (centroid) setSelectedUpazila(centroid);
          },
          mouseover: (e) => {
            const target = e.target as L.Path;
            target.setStyle({ weight: 1.8, color: isDark ? '#e2e8f0' : '#0f172a' });
          },
          mouseout: (e) => {
            layer.resetStyle(e.target as L.Layer);
          },
        });
      },
    }).addTo(map);

    upazilaLayerRef.current = layer;
    // Ensure markers & overlays stay above upazilas
    if (markersLayerRef.current) {
      markersLayerRef.current.eachLayer((l) => {
        if ('bringToFront' in l && typeof l.bringToFront === 'function') l.bringToFront();
      });
    }
  }, [
    upazilas,
    showUpazilas,
    choroplethMode,
    activeEvent,
    centroidMap,
    cumulativeCounts,
    maxCumulativeCount,
    isDark,
  ]);

  // Render epicenter markers
  useEffect(() => {
    const group = markersLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (!showEpicenters) return;

    const visibleEvents =
      showCumulativeTrail && chronologicalEvents.length > 0
        ? chronologicalEvents.slice(0, playbackIndex + 1)
        : events;

    for (const ev of visibleEvents) {
      const style = getMagnitudeStyle(ev.category);
      const isSelected = activeEvent?.id === ev.id;
      const radius = Math.max(4.5, Math.min(18, Math.pow(ev.magnitude, 1.52) * 1.15));

      const marker = L.circleMarker([ev.latitude, ev.longitude], {
        radius: isSelected ? radius + 2.5 : radius,
        fillColor: style.color,
        color: isSelected ? (isDark ? '#f8fafc' : '#0f172a') : '#ffffff',
        weight: isSelected ? 2.5 : 1.1,
        opacity: isSelected ? 1 : 0.9,
        fillOpacity: isSelected ? 0.95 : 0.72,
      });

      marker.bindTooltip(
        () => {
          const box = document.createElement('div');
          const top = document.createElement('div');
          top.style.fontWeight = '600';
          top.textContent = `M${ev.magnitude.toFixed(1)} · ${ev.category}`;
          box.appendChild(top);

          const loc = document.createElement('div');
          loc.textContent = ev.location;
          box.appendChild(loc);

          const dt = document.createElement('div');
          dt.style.fontFamily = 'JetBrains Mono, monospace';
          dt.style.fontSize = '11px';
          dt.style.opacity = '0.78';
          dt.textContent = `${ev.dateTimeBst} BST · ${ev.distanceKm} km ${ev.direction}`;
          box.appendChild(dt);

          const hint = document.createElement('div');
          hint.style.fontSize = '10px';
          hint.style.marginTop = '2px';
          hint.style.opacity = '0.65';
          hint.textContent = 'Click for depth & epicenter analysis';
          box.appendChild(hint);
          return box;
        },
        { className: 'observatory-tooltip', direction: 'top', offset: [0, -6] }
      );

      marker.on('click', () => {
        onSelectEvent(ev);
        onOpenDetail(ev);
      });

      marker.addTo(group);
    }
  }, [
    events,
    chronologicalEvents,
    showCumulativeTrail,
    playbackIndex,
    showEpicenters,
    activeEvent,
    isDark,
    onSelectEvent,
    onOpenDetail,
  ]);

  // Render active event wave animation + Dhaka BMD station line
  useEffect(() => {
    const group = overlayLayerRef.current;
    if (!group) return;
    group.clearLayers();

    // Dhaka BMD reference station marker
    const stationMarker = L.circleMarker([DHAKA_STATION.lat, DHAKA_STATION.lon], {
      radius: 4.5,
      fillColor: isDark ? '#38bdf8' : '#1d4ed8',
      color: '#ffffff',
      weight: 1.5,
      fillOpacity: 1,
    }).bindTooltip(
      () => {
        const div = document.createElement('div');
        div.style.fontWeight = '600';
        div.textContent = DHAKA_STATION.name;
        const coords = document.createElement('div');
        coords.style.fontFamily = 'JetBrains Mono, monospace';
        coords.style.fontSize = '11px';
        coords.style.opacity = '0.8';
        coords.textContent = `${DHAKA_STATION.lat.toFixed(4)}°N, ${DHAKA_STATION.lon.toFixed(4)}°E`;
        div.appendChild(coords);
        return div;
      },
      { className: 'observatory-tooltip' }
    );
    stationMarker.addTo(group);

    if (!activeEvent) return;

    // Bearing line from Dhaka BMD station to active epicenter
    if (showStationLine) {
      L.polyline(
        [
          [DHAKA_STATION.lat, DHAKA_STATION.lon],
          [activeEvent.latitude, activeEvent.longitude],
        ],
        {
          color: isDark ? '#60a5fa' : '#1d4ed8',
          weight: 1.5,
          dashArray: '5, 5',
          opacity: 0.72,
          interactive: false,
        }
      ).addTo(group);
    }

    // Animated expanding seismic P/S-wave rings using compositor CSS transform
    if (showWaves) {
      const style = getMagnitudeStyle(activeEvent.category);
      const sizePx = Math.max(96, Math.min(260, activeEvent.magnitude * 34));

      const iconEl = document.createElement('div');
      iconEl.style.position = 'relative';
      iconEl.style.width = `${sizePx}px`;
      iconEl.style.height = `${sizePx}px`;
      iconEl.style.pointerEvents = 'none';

      for (const extraClass of ['', 'seismic-wave-ring-delay', 'seismic-wave-ring-delay-2']) {
        const ring = document.createElement('span');
        ring.className = `seismic-wave-ring ${extraClass}`.trim();
        ring.style.border = `2px solid ${style.color}`;
        iconEl.appendChild(ring);
      }

      const waveIcon = L.divIcon({
        html: iconEl,
        className: 'bg-transparent border-0',
        iconSize: [sizePx, sizePx],
        iconAnchor: [sizePx / 2, sizePx / 2],
      });

      L.marker([activeEvent.latitude, activeEvent.longitude], {
        icon: waveIcon,
        interactive: false,
        zIndexOffset: -50,
      }).addTo(group);
    }
  }, [activeEvent, showWaves, showStationLine, isDark]);

  // Smooth pan when user clicks "Locate on Map" from modal or table
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeEvent || focusTrigger === 0) return;
    const targetZoom = activeEvent.isInsideBangladesh ? 8 : Math.max(6, map.getZoom());
    map.flyTo([activeEvent.latitude, activeEvent.longitude], targetZoom, {
      duration: 0.7,
    });
  }, [focusTrigger, activeEvent]);

  const resetBangladeshView = () => {
    mapRef.current?.flyTo([23.8, 90.4], 7, { duration: 0.6 });
  };

  const selectedUpazilaStats = useMemo(() => {
    if (!selectedUpazila) return null;
    const cumCount = cumulativeCounts.get(selectedUpazila.pcod) ?? 0;
    let distKm: number | null = null;
    let mmiInfo = null;
    if (activeEvent) {
      distKm = haversineKm(activeEvent.latitude, activeEvent.longitude, selectedUpazila.lat, selectedUpazila.lon);
      mmiInfo = describeMmi(calculateMmi(activeEvent.magnitude, distKm, activeEvent.estimatedDepthKm), isDark);
    }
    return { cumCount, distKm, mmiInfo };
  }, [selectedUpazila, cumulativeCounts, activeEvent, isDark]);

  const activeStyle = activeEvent ? getMagnitudeStyle(activeEvent.category) : null;

  return (
    <section
      id="spatial-map"
      aria-label="Animated Seismic Map and Bangladesh Upazila Spatial Distribution"
      className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
    >
      {/* Map Toolbar Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            Spatial Distribution & Felt Area Map
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {upazilaCentroids.length > 0 ? `${upazilaCentroids.length} Bangladesh upazilas` : 'Loading boundaries…'}
          </span>
        </div>

        {/* Choropleth mode segmented control + Layer toggles */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setChoroplethMode('impact')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                choroplethMode === 'impact'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Event Felt Area
            </button>
            <button
              type="button"
              onClick={() => setChoroplethMode('cumulative')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                choroplethMode === 'cumulative'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Cumulative Exposure
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowUpazilas((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showUpazilas
                ? 'border-blue-600/30 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-950/40 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Upazilas
          </button>

          <button
            type="button"
            onClick={() => setShowWaves((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showWaves
                ? 'border-blue-600/30 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-950/40 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Wave Rings
          </button>

          <button
            type="button"
            onClick={() => setShowStationLine((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showStationLine
                ? 'border-blue-600/30 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-950/40 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Bearing Line
          </button>

          <button
            type="button"
            onClick={() => setShowEpicenters((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showEpicenters
                ? 'border-blue-600/30 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-950/40 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Epicenters
          </button>

          <button
            type="button"
            onClick={resetBangladeshView}
            title="Reset view to Bangladesh"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Reset View
          </button>
        </div>
      </div>

      {/* Main Map Canvas Stage */}
      <div className="relative w-full h-[460px] lg:h-[540px]">
        <div ref={containerRef} className="w-full h-full z-0" />

        {/* Selected Event Readout Overlay (top-right inside map, compact hairline card) */}
        {activeEvent && (
          <div className="absolute top-3 right-3 z-[400] max-w-[270px] w-[calc(100%-64px)] sm:w-auto bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-md p-3">
            <div className="flex items-baseline justify-between gap-3">
              <div className="font-mono text-xl font-bold tabular-nums" style={{ color: activeStyle?.color }}>
                M{activeEvent.magnitude.toFixed(1)}
              </div>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                {activeEvent.category}
              </span>
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
              {activeEvent.location}
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums space-y-0.5">
              <div>{activeEvent.dateTimeBst} BST</div>
              <div>
                {activeEvent.latitude.toFixed(2)}°N, {activeEvent.longitude.toFixed(2)}°E · {activeEvent.distanceKm} km {activeEvent.direction}
              </div>
              <div>
                Est. felt upazilas (MMI ≥ III): <span className="font-semibold text-slate-900 dark:text-slate-100">{activeImpactStats.feltCount}</span>
                {activeImpactStats.strongestUpazila ? ` · Peak: ${activeImpactStats.strongestUpazila}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenDetail(activeEvent)}
              className="mt-2.5 w-full px-3 py-1.5 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
            >
              Inspect Depth & Epicenter
            </button>
          </div>
        )}

        {/* Selected Upazila Inspector Overlay (bottom-right) */}
        {selectedUpazila && selectedUpazilaStats && (
          <div className="absolute bottom-3 right-3 z-[400] max-w-[260px] bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-md p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {selectedUpazila.name} Upazila
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedUpazila.division} Division · {selectedUpazila.pcod}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUpazila(null)}
                className="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 px-1"
                aria-label="Close upazila summary"
              >
                ×
              </button>
            </div>
            <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300 space-y-0.5">
              {selectedUpazilaStats.distKm !== null && selectedUpazilaStats.mmiInfo && (
                <>
                  <div>Distance from epicenter: {Math.round(selectedUpazilaStats.distKm)} km</div>
                  <div>
                    Est. Intensity: MMI {selectedUpazilaStats.mmiInfo.roman} ({selectedUpazilaStats.mmiInfo.label})
                  </div>
                </>
              )}
              <div>Historical felt count (MMI ≥ III): {selectedUpazilaStats.cumCount}</div>
            </div>
          </div>
        )}

        {/* Legend (bottom-left) */}
        <div className="absolute bottom-3 left-3 z-[400] bg-white/92 dark:bg-[#0F172A]/92 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-md px-3 py-2 text-[11px]">
          {choroplethMode === 'impact' ? (
            <div>
              <div className="font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Estimated Felt Intensity (MMI)
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {[
                  { label: 'I–II Faint', color: isDark ? '#38bdf8' : '#0ea5e9' },
                  { label: 'III Weak', color: '#eab308' },
                  { label: 'IV Light', color: '#f59e0b' },
                  { label: 'V Mod.', color: '#ea580c' },
                  { label: 'VI Strong', color: '#dc2626' },
                  { label: 'VII+ Severe', color: '#991b1b' },
                ].map((item) => (
                  <div key={item.label} className="flex items-center gap-1 whitespace-nowrap">
                    <span className="inline-block w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: item.color }} />
                    <span className="text-slate-600 dark:text-slate-400">{item.label}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <div className="font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Cumulative Felt Events (MMI ≥ III)
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">0</span>
                <div className="flex h-2.5 w-32 rounded-[2px] overflow-hidden">
                  <span className="flex-1" style={{ backgroundColor: isDark ? '#1e3a5f' : '#bae6fd' }} />
                  <span className="flex-1" style={{ backgroundColor: '#38bdf8' }} />
                  <span className="flex-1" style={{ backgroundColor: '#f59e0b' }} />
                  <span className="flex-1" style={{ backgroundColor: '#ea580c' }} />
                  <span className="flex-1" style={{ backgroundColor: '#dc2626' }} />
                  <span className="flex-1" style={{ backgroundColor: '#991b1b' }} />
                </div>
                <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">{maxCumulativeCount}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Animated Timeseries Playback Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D131F]">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onChangePlaybackIndex(Math.max(0, playbackIndex - 1))}
            disabled={chronologicalEvents.length === 0 || playbackIndex <= 0}
            aria-label="Previous event"
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={chronologicalEvents.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Play Timeline'}
          </button>

          <button
            type="button"
            onClick={() => onChangePlaybackIndex(Math.min(chronologicalEvents.length - 1, playbackIndex + 1))}
            disabled={chronologicalEvents.length === 0 || playbackIndex >= chronologicalEvents.length - 1}
            aria-label="Next event"
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              onChangePlaybackIndex(0);
            }}
            disabled={chronologicalEvents.length === 0}
            aria-label="Restart timeline"
            title="Restart timeline from earliest filtered event"
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Scrubber */}
        <div className="flex-1 flex items-center gap-3 min-w-0">
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            {chronologicalEvents[0]?.dateKey ?? '—'}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, chronologicalEvents.length - 1)}
            value={playbackIndex}
            onChange={(e) => onChangePlaybackIndex(Number(e.target.value))}
            aria-label="Earthquake timeline scrubber"
            className="seismic-scrubber flex-1 bg-slate-200 dark:bg-slate-700"
          />
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            {chronologicalEvents[chronologicalEvents.length - 1]?.dateKey ?? '—'}
          </span>
        </div>

        {/* Speed & Trail controls */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
            {chronologicalEvents.length > 0 ? `${playbackIndex + 1}/${chronologicalEvents.length}` : '0/0'}
          </div>
          <div className="inline-flex items-center p-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
            {[0.5, 1, 2, 4].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setPlaybackSpeed(spd)}
                className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded transition-colors whitespace-nowrap ${
                  playbackSpeed === spd
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {spd}×
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap cursor-pointer">
            <input
              type="checkbox"
              checked={showCumulativeTrail}
              onChange={(e) => setShowCumulativeTrail(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600"
            />
            Trail only
          </label>
        </div>
      </div>
    </section>
  );
}
