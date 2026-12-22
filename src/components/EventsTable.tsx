import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, MapPin, Search } from 'lucide-react';
import type { EarthquakeEvent } from '../types/seismic';
import { getMagnitudeStyle } from '../utils/seismic';

interface EventsTableProps {
  events: EarthquakeEvent[];
  activeEventId: string | null;
  onOpenDetail: (ev: EarthquakeEvent) => void;
  onLocateOnMap: (ev: EarthquakeEvent) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
}

type SortKey = 'timestampMs' | 'magnitude' | 'distanceKm' | 'location';

const PAGE_SIZE = 18;

export default function EventsTable({
  events,
  activeEventId,
  onOpenDetail,
  onLocateOnMap,
  searchQuery,
  onSearchChange,
}: EventsTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('timestampMs');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'location' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const sortedEvents = useMemo(() => {
    const copy = [...events];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'location') {
        cmp = a.location.localeCompare(b.location);
      } else {
        cmp = a[sortKey] - b[sortKey];
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [events, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedEvents.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = sortedEvents.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const renderSortArrow = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortDir === 'asc' ? (
      <ArrowUp className="inline w-3 h-3 ml-1 opacity-80" />
    ) : (
      <ArrowDown className="inline w-3 h-3 ml-1 opacity-80" />
    );
  };

  return (
    <section
      id="events"
      className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
    >
      {/* Header & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Seismic Bulletin Catalog
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Showing {sortedEvents.length} recorded events · Click any row for depth & epicenter analysis
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setPage(1);
            }}
            placeholder="Search location, region, ID…"
            aria-label="Search earthquakes"
            className="w-full pl-9 pr-3 py-1.5 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
          />
        </div>
      </div>

      {/* Responsive Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0D131F] text-xs font-semibold text-slate-600 dark:text-slate-400">
              <th className="py-2.5 px-4 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('timestampMs')}
                  className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                >
                  Origin Time (BST)
                  {renderSortArrow('timestampMs')}
                </button>
              </th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('magnitude')}
                  className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                >
                  Magnitude
                  {renderSortArrow('magnitude')}
                </button>
              </th>
              <th className="py-2.5 px-4 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('location')}
                  className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                >
                  Epicenter Location
                  {renderSortArrow('location')}
                </button>
              </th>
              <th className="py-2.5 px-3 whitespace-nowrap">Coordinates</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('distanceKm')}
                  className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                >
                  Distance from Dhaka
                  {renderSortArrow('distanceKm')}
                </button>
              </th>
              <th className="py-2.5 px-3 whitespace-nowrap">Classification</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">Map</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  No earthquakes match the active search or filters.
                </td>
              </tr>
            ) : (
              pageRows.map((ev) => {
                const st = getMagnitudeStyle(ev.category);
                const isActive = ev.id === activeEventId;
                return (
                  <tr
                    key={ev.id}
                    onClick={() => onOpenDetail(ev)}
                    className={`cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/45'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {ev.dateTimeBst}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap" style={{ color: st.color }}>
                      {ev.magnitude.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900 dark:text-slate-100">
                      <div className="font-medium truncate max-w-[280px]">{ev.location}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {ev.regionGroup} · ID {ev.id}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {ev.latitude.toFixed(2)}°N, {ev.longitude.toFixed(2)}°E
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {ev.distanceKm} km <span className="text-slate-400">{ev.direction}</span>
                    </td>
                    <td className={`py-2.5 px-3 text-xs font-medium whitespace-nowrap ${st.textLight} ${st.textDark}`}>
                      {ev.category}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onLocateOnMap(ev);
                        }}
                        title="Locate epicenter on map"
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <MapPin className="w-3 h-3" />
                        Locate
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D131F] text-xs text-slate-600 dark:text-slate-400">
        <span className="font-mono tabular-nums">
          Page {safePage} of {totalPages} ({sortedEvents.length} records)
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
