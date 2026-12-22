import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Moon, RefreshCw, Sun } from 'lucide-react';
import ChartsSection from './components/ChartsSection';
import EventDetailModal from './components/EventDetailModal';
import EventsTable from './components/EventsTable';
import SpatialMap from './components/SpatialMap';
import type { EarthquakeEvent, RawBmdEvent, UpazilaCentroid, UpazilaGeoJson } from './types/seismic';
import {
  buildCsvContent,
  enrichGeoJsonWithDivisions,
  extractUpazilaCentroids,
  normalizeBmdEvents,
} from './utils/seismic';

type MagFilter = 'all' | 'lt4' | 'gte4' | 'gte5' | 'gte6';
type ScopeFilter = 'all' | 'bangladesh';

const DAY_MS = 24 * 60 * 60 * 1000;

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('bso-theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  const [allEvents, setAllEvents] = useState<EarthquakeEvent[]>([]);
  const [upazilas, setUpazilas] = useState<UpazilaGeoJson | null>(null);
  const [upazilaCentroids, setUpazilaCentroids] = useState<UpazilaCentroid[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);

  const [loadingEvents, setLoadingEvents] = useState(true);
  const [errorEvents, setErrorEvents] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [magFilter, setMagFilter] = useState<MagFilter>('all');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [modalEvent, setModalEvent] = useState<EarthquakeEvent | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const [focusTrigger, setFocusTrigger] = useState(0);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('bso-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  const loadEarthquakes = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoadingEvents(true);
    setErrorEvents(null);

    try {
      const res = await fetch('/api/earthquakes');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: RawBmdEvent[]; fetchedAt?: string };
      const normalized = normalizeBmdEvents(Array.isArray(json.data) ? json.data : []);
      setAllEvents(normalized);
      setFetchedAt(json.fetchedAt ?? new Date().toISOString());
      if (normalized.length > 0) {
        setActiveEventId((prev) => prev ?? normalized[0].id);
        setPlaybackIndex(normalized.length - 1);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load BMD seismic feed';
      setErrorEvents(msg);
    } finally {
      setLoadingEvents(false);
      setRefreshing(false);
    }
  }, []);

  const loadUpazilas = useCallback(async () => {
    try {
      const res = await fetch('/api/upazilas');
      if (!res.ok) return;
      const geo = (await res.json()) as UpazilaGeoJson;
      if (!geo || !Array.isArray(geo.features)) return;
      const enriched = enrichGeoJsonWithDivisions(geo);
      setUpazilas(enriched);
      setUpazilaCentroids(extractUpazilaCentroids(enriched));
    } catch {
      // Map still renders epicenters cleanly if GeoJSON fetch fails
    }
  }, []);

  useEffect(() => {
    void loadEarthquakes(false);
    void loadUpazilas();
  }, [loadEarthquakes, loadUpazilas]);

  // Apply interactive magnitude, scope, and search filters
  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEvents.filter((ev) => {
      if (scopeFilter === 'bangladesh' && !ev.isInsideBangladesh) return false;
      if (magFilter === 'lt4' && ev.magnitude >= 4.0) return false;
      if (magFilter === 'gte4' && ev.magnitude < 4.0) return false;
      if (magFilter === 'gte5' && ev.magnitude < 5.0) return false;
      if (magFilter === 'gte6' && ev.magnitude < 6.0) return false;
      if (q) {
        const hay = `${ev.location} ${ev.regionGroup} ${ev.id} ${ev.category} ${ev.dfoName} ${ev.dateKey}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allEvents, magFilter, scopeFilter, searchQuery]);

  // Chronological (oldest -> newest) list for animated timeline playback
  const chronologicalEvents = useMemo(() => {
    return [...filteredEvents].sort((a, b) => a.timestampMs - b.timestampMs);
  }, [filteredEvents]);

  // Clamp playbackIndex whenever filters change
  useEffect(() => {
    if (chronologicalEvents.length === 0) {
      setPlaybackIndex(0);
      setIsPlaying(false);
      return;
    }
    setPlaybackIndex((prev) => Math.min(prev, chronologicalEvents.length - 1));
  }, [chronologicalEvents.length]);

  const activeEvent = useMemo(() => {
    if (filteredEvents.length === 0) return null;
    const found = filteredEvents.find((e) => e.id === activeEventId);
    return found ?? chronologicalEvents[playbackIndex] ?? filteredEvents[0];
  }, [filteredEvents, activeEventId, chronologicalEvents, playbackIndex]);

  const handleSelectEvent = useCallback(
    (ev: EarthquakeEvent) => {
      setActiveEventId(ev.id);
      const idx = chronologicalEvents.findIndex((item) => item.id === ev.id);
      if (idx >= 0) setPlaybackIndex(idx);
    },
    [chronologicalEvents]
  );

  const handleChangePlaybackIndex = useCallback(
    (index: number) => {
      setPlaybackIndex(index);
      const ev = chronologicalEvents[index];
      if (ev) setActiveEventId(ev.id);
    },
    [chronologicalEvents]
  );

  const handleLocateOnMap = useCallback(
    (ev: EarthquakeEvent) => {
      setIsPlaying(false);
      handleSelectEvent(ev);
      setFocusTrigger((n) => n + 1);
      const el = document.getElementById('spatial-map');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [handleSelectEvent]
  );

  const handleExportCsv = () => {
    const csv = buildCsvContent(filteredEvents);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bengal-seismic-bulletins-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Summary KPIs derived from real filtered dataset
  const kpis = useMemo(() => {
    if (filteredEvents.length === 0) {
      return {
        total: 0,
        span: '—',
        peakMag: 0,
        peakLocation: '—',
        last30Count: 0,
        latestDate: '—',
        avgMag: 0,
        bdCount: 0,
      };
    }

    const sortedByDate = [...filteredEvents].sort((a, b) => a.timestampMs - b.timestampMs);
    const latest = sortedByDate[sortedByDate.length - 1];
    const earliest = sortedByDate[0];

    let peak = filteredEvents[0];
    let magSum = 0;
    let bdCount = 0;
    const cutoff30 = latest.timestampMs - 30 * DAY_MS;
    let last30Count = 0;

    for (const ev of filteredEvents) {
      if (ev.magnitude > peak.magnitude) peak = ev;
      magSum += ev.magnitude;
      if (ev.isInsideBangladesh) bdCount += 1;
      if (ev.timestampMs >= cutoff30) last30Count += 1;
    }

    return {
      total: filteredEvents.length,
      span: `${earliest.dateKey.slice(0, 4)}–${latest.dateKey.slice(0, 4)}`,
      peakMag: peak.magnitude,
      peakLocation: peak.location,
      last30Count,
      latestDate: latest.dateKey,
      avgMag: magSum / filteredEvents.length,
      bdCount,
    };
  }, [filteredEvents]);

  const hasFiltersActive = magFilter !== 'all' || scopeFilter !== 'all' || searchQuery.trim() !== '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#090D14] dark:text-slate-100 transition-colors">
      {/* Top Bar Contract: strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-50 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark */}
          <a
            href="#overview"
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Bengal Seismic
          </a>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <a href="#overview" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Overview
            </a>
            <a href="#spatial-map" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Spatial Map
            </a>
            <a href="#trends" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Trends
            </a>
            <a href="#events" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Events
            </a>
          </nav>

          {/* Zone 3: Single primary action */}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredEvents.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </header>

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Hero Header + Utility Filters */}
        <section id="overview" className="space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h1
                className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
                style={{ textWrap: 'balance' }}
              >
                Bangladesh Earthquake & Upazila Impact Observatory
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Live seismic bulletin monitoring from Bangladesh Meteorological Department paired with 544 administrative upazila polygons for felt-area intensity modeling, magnitude trends, and depth analysis.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadEarthquakes(true)}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh Feed
              </button>

              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {isDark ? 'Light Mode' : 'Dark Mode'}
              </button>
            </div>
          </div>

          {/* 4-Column Tabular KPI Strip */}
          {loadingEvents ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 animate-pulse"
                />
              ))}
            </div>
          ) : errorEvents ? (
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm text-red-800 dark:text-red-300">
                Could not load live seismic bulletins ({errorEvents}).
              </div>
              <button
                type="button"
                onClick={() => void loadEarthquakes(true)}
                className="px-3 py-1.5 text-xs font-medium rounded bg-red-700 text-white hover:bg-red-800 transition-colors"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Recorded Bulletins
                </div>
                <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {kpis.total}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {kpis.span} · {kpis.bdCount} inside Bangladesh
                </div>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Peak Magnitude
                </div>
                <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-red-700 dark:text-red-400">
                  M{kpis.peakMag.toFixed(1)}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {kpis.peakLocation}
                </div>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  30-Day Bulletin Window
                </div>
                <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {kpis.last30Count} <span className="text-xs font-normal text-slate-400">events</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Latest: {kpis.latestDate}
                </div>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Mean Magnitude
                </div>
                <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  M{kpis.avgMag.toFixed(2)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {fetchedAt ? `Synced ${new Date(fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Live BMD source'}
                </div>
              </div>
            </div>
          )}

          {/* Global Interactive Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-2 border-y border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Magnitude:
                </span>
                <div className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800">
                  {[
                    { id: 'all' as const, label: 'All' },
                    { id: 'lt4' as const, label: '< 4.0' },
                    { id: 'gte4' as const, label: '4.0+' },
                    { id: 'gte5' as const, label: '5.0+' },
                    { id: 'gte6' as const, label: '6.0+' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMagFilter(opt.id)}
                      className={`px-2.5 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                        magFilter === opt.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Scope:
                </span>
                <div className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800">
                  {[
                    { id: 'all' as const, label: 'All Regional' },
                    { id: 'bangladesh' as const, label: 'Bangladesh Only' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setScopeFilter(opt.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                        scopeFilter === opt.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono tabular-nums whitespace-nowrap">
                {filteredEvents.length} of {allEvents.length} events shown
              </span>
              {hasFiltersActive && (
                <button
                  type="button"
                  onClick={() => {
                    setMagFilter('all');
                    setScopeFilter('all');
                    setSearchQuery('');
                  }}
                  className="text-blue-700 dark:text-blue-400 hover:underline font-medium whitespace-nowrap"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Animated Spatial Map + Upazila Felt Area Choropleth */}
        <SpatialMap
          events={filteredEvents}
          upazilas={upazilas}
          upazilaCentroids={upazilaCentroids}
          activeEvent={activeEvent}
          onSelectEvent={handleSelectEvent}
          onOpenDetail={setModalEvent}
          isDark={isDark}
          isPlaying={isPlaying}
          onTogglePlay={() => {
            if (!isPlaying && playbackIndex >= chronologicalEvents.length - 1 && chronologicalEvents.length > 0) {
              setPlaybackIndex(0);
              setActiveEventId(chronologicalEvents[0].id);
            }
            setIsPlaying((p) => !p);
          }}
          playbackIndex={playbackIndex}
          onChangePlaybackIndex={handleChangePlaybackIndex}
          chronologicalEvents={chronologicalEvents}
          focusTrigger={focusTrigger}
        />

        {/* Interactive Charts & Magnitude Trends */}
        <ChartsSection
          allEvents={allEvents}
          filteredEvents={filteredEvents}
          onOpenDetail={setModalEvent}
          isDark={isDark}
        />

        {/* Full Searchable, Sortable Bulletin Catalog */}
        <EventsTable
          events={filteredEvents}
          activeEventId={activeEvent?.id ?? null}
          onOpenDetail={setModalEvent}
          onLocateOnMap={handleLocateOnMap}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
        />
      </main>

      {/* Clean Minimal Footer */}
      <footer className="mt-10 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F17]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div>
            Bengal Seismic Observatory · Primary data from Bangladesh Meteorological Department (BMD)
          </div>
          <div>
            Upazila boundaries: DLS GeoJSON ({upazilaCentroids.length || 544} features) · Depth cross-check: USGS ComCat
          </div>
        </div>
      </footer>

      {/* Detailed Earthquake Modal */}
      <EventDetailModal
        event={modalEvent}
        upazilaCentroids={upazilaCentroids}
        onClose={() => setModalEvent(null)}
        onLocateOnMap={handleLocateOnMap}
        isDark={isDark}
      />
    </div>
  );
}
