import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { EarthquakeEvent, MagnitudeClass } from '../types/seismic';
import { getMagnitudeStyle } from '../utils/seismic';

interface ChartsSectionProps {
  allEvents: EarthquakeEvent[];
  filteredEvents: EarthquakeEvent[];
  onOpenDetail: (ev: EarthquakeEvent) => void;
  isDark: boolean;
}

type TrendRange = '30d' | '90d' | '1y' | 'all';
type BreakdownView = 'category' | 'region';

const DAY_MS = 24 * 60 * 60 * 1000;

interface TrendPoint {
  id: string;
  label: string;
  dateKey: string;
  magnitude: number;
  movingAvg: number;
  location: string;
  category: MagnitudeClass;
  distanceKm: number;
  direction: string;
  dateTimeBst: string;
  eventRef: EarthquakeEvent;
}

export default function ChartsSection({
  allEvents,
  filteredEvents,
  onOpenDetail,
  isDark,
}: ChartsSectionProps) {
  const [range, setRange] = useState<TrendRange>('30d');
  const [breakdownView, setBreakdownView] = useState<BreakdownView>('category');

  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisTickColor = isDark ? '#94a3b8' : '#64748b';

  // Anchor "Last 30 Days" to the latest BMD bulletin timestamp so the trend chart
  // always displays the most recent 30-day active window even if BMD pauses bulletins.
  const latestTimestampMs = useMemo(() => {
    if (allEvents.length === 0) return Date.now();
    return Math.max(...allEvents.map((e) => e.timestampMs));
  }, [allEvents]);

  const { trendEvents, windowLabel } = useMemo(() => {
    const source = [...allEvents].sort((a, b) => a.timestampMs - b.timestampMs);
    if (source.length === 0) return { trendEvents: [], windowLabel: 'No data' };

    if (range === 'all') {
      return {
        trendEvents: source,
        windowLabel: `${source[0].dateKey} to ${source[source.length - 1].dateKey}`,
      };
    }

    const days = range === '30d' ? 30 : range === '90d' ? 90 : 365;
    // Slight padding (+1 day) to include boundary events cleanly
    const cutoff = latestTimestampMs - days * DAY_MS;
    const sliced = source.filter((e) => e.timestampMs >= cutoff);

    // Format window span
    const startStr = new Date(cutoff).toISOString().slice(0, 10);
    const endStr = new Date(latestTimestampMs).toISOString().slice(0, 10);

    // If last 30 days has fewer than 3 events, expand quietly to last 45d note or keep exact 30d + note
    return {
      trendEvents: sliced,
      windowLabel: `${startStr} to ${endStr}`,
    };
  }, [allEvents, range, latestTimestampMs]);

  const trendData: TrendPoint[] = useMemo(() => {
    return trendEvents.map((ev, idx, arr) => {
      const start = Math.max(0, idx - 2);
      const slice = arr.slice(start, idx + 1);
      const avg = slice.reduce((acc, item) => acc + item.magnitude, 0) / slice.length;
      return {
        id: ev.id,
        label: ev.dateKey.slice(5), // MM-DD
        dateKey: ev.dateKey,
        magnitude: ev.magnitude,
        movingAvg: Number(avg.toFixed(2)),
        location: ev.location,
        category: ev.category,
        distanceKm: ev.distanceKm,
        direction: ev.direction,
        dateTimeBst: ev.dateTimeBst,
        eventRef: ev,
      };
    });
  }, [trendEvents]);

  const trendStats = useMemo(() => {
    if (trendEvents.length === 0) return { count: 0, max: 0, avg: 0 };
    const max = Math.max(...trendEvents.map((e) => e.magnitude));
    const avg = trendEvents.reduce((s, e) => s + e.magnitude, 0) / trendEvents.length;
    return { count: trendEvents.length, max, avg };
  }, [trendEvents]);

  // Monthly activity frequency + peak magnitude across filtered events
  const monthlyData = useMemo(() => {
    const map = new Map<string, { month: string; count: number; maxMag: number; avgMag: number; sumMag: number }>();
    for (const ev of filteredEvents) {
      const prev = map.get(ev.monthKey);
      if (!prev) {
        map.set(ev.monthKey, {
          month: ev.monthKey,
          count: 1,
          maxMag: ev.magnitude,
          avgMag: ev.magnitude,
          sumMag: ev.magnitude,
        });
      } else {
        prev.count += 1;
        prev.sumMag += ev.magnitude;
        prev.avgMag = Number((prev.sumMag / prev.count).toFixed(2));
        if (ev.magnitude > prev.maxMag) prev.maxMag = ev.magnitude;
      }
    }
    return [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
  }, [filteredEvents]);

  // Category distribution
  const categoryData = useMemo(() => {
    const order: MagnitudeClass[] = ['Micro', 'Minor', 'Light', 'Moderate', 'Strong', 'Major'];
    const counts = new Map<MagnitudeClass, number>();
    for (const c of order) counts.set(c, 0);
    for (const ev of filteredEvents) {
      counts.set(ev.category, (counts.get(ev.category) ?? 0) + 1);
    }
    return order.map((cat) => ({
      name: cat,
      count: counts.get(cat) ?? 0,
      color: getMagnitudeStyle(cat).color,
    }));
  }, [filteredEvents]);

  // Regional source distribution
  const regionData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of filteredEvents) {
      counts.set(ev.regionGroup, (counts.get(ev.regionGroup) ?? 0) + 1);
    }
    const palette = ['#1d4ed8', '#0284c7', '#0d9488', '#d97706', '#ea580c', '#64748b'];
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, count], idx) => ({
        name,
        count,
        color: palette[idx % palette.length],
      }));
  }, [filteredEvents]);

  const activeBreakdown = breakdownView === 'category' ? categoryData : regionData;

  return (
    <section id="trends" className="space-y-6">
      {/* Primary Magnitude Trend Timeseries Card */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800/80">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Magnitude Trends Over Time
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Window: {windowLabel} · {trendStats.count} events · Peak M{trendStats.max.toFixed(1)} · Mean M{trendStats.avg.toFixed(2)}
              {range === '30d' && ' (anchored to latest BMD bulletin)'}
            </p>
          </div>

          <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 self-start">
            {[
              { id: '30d' as const, label: 'Last 30 Days' },
              { id: '90d' as const, label: '90 Days' },
              { id: '1y' as const, label: '1 Year' },
              { id: 'all' as const, label: 'All Data' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRange(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  range === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 h-[300px] w-full">
          {trendData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              No earthquake bulletins recorded in this window. Try expanding to 90 Days or 1 Year.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={trendData}
                margin={{ top: 14, right: 18, left: -12, bottom: 8 }}
                onClick={(state) => {
                  const payload = (state as { activePayload?: Array<{ payload?: TrendPoint }> })?.activePayload?.[0]?.payload;
                  if (payload?.eventRef) onOpenDetail(payload.eventRef);
                }}
              >
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey={range === 'all' || range === '1y' ? 'dateKey' : 'label'}
                  tick={{ fill: axisTickColor, fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={{ stroke: gridStroke }}
                  minTickGap={24}
                />
                <YAxis
                  domain={[2, 8]}
                  tick={{ fill: axisTickColor, fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `M${v}`}
                />
                <ReferenceLine
                  y={5}
                  stroke="#ea580c"
                  strokeDasharray="4 4"
                  strokeOpacity={0.55}
                  label={{
                    value: 'Moderate M5.0',
                    position: 'insideTopRight',
                    fill: isDark ? '#fb923c' : '#c2410c',
                    fontSize: 10,
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                />
                <Tooltip
                  cursor={{ stroke: isDark ? '#475569' : '#cbd5e1', strokeWidth: 1, strokeDasharray: '3 3' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload as TrendPoint;
                    const st = getMagnitudeStyle(pt.category);
                    return (
                      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-md p-2.5 text-xs shadow-sm">
                        <div className="font-mono font-semibold tabular-nums" style={{ color: st.color }}>
                          M{pt.magnitude.toFixed(1)} · {pt.category}
                        </div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{pt.location}</div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {pt.dateTimeBst} BST
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          3-event avg: M{pt.movingAvg.toFixed(2)} · {pt.distanceKm} km {pt.direction}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-1">Click point to open depth analysis</div>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="magnitude"
                  barSize={range === '30d' ? 28 : range === '90d' ? 16 : 6}
                  radius={[3, 3, 0, 0]}
                  cursor="pointer"
                >
                  {trendData.map((entry) => (
                    <Cell key={entry.id} fill={getMagnitudeStyle(entry.category).color} fillOpacity={0.82} />
                  ))}
                </Bar>
                <Line
                  type="monotone"
                  dataKey="movingAvg"
                  name="3-event moving average"
                  stroke={isDark ? '#60a5fa' : '#1d4ed8'}
                  strokeWidth={2}
                  dot={trendData.length <= 25 ? { r: 3, fill: isDark ? '#60a5fa' : '#1d4ed8', strokeWidth: 0 } : false}
                  activeDot={{ r: 5, cursor: 'pointer' }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Click any bar or data point to inspect epicenter coordinates and focal depth.</span>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-blue-700 dark:bg-blue-400" />
              3-event rolling mean
            </span>
            {range === '30d' && trendStats.count <= 3 && (
              <button
                type="button"
                onClick={() => setRange('90d')}
                className="text-blue-700 dark:text-blue-400 hover:underline font-medium"
              >
                Expand to 90 days →
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Secondary 2-Column Analytical Pair */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Monthly Event Frequency & Peak Magnitude */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800/80">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Monthly Activity & Peak Magnitude
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Event count per month (bars) paired with peak recorded magnitude (line)
            </p>
          </div>
          <div className="mt-4 h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={monthlyData} margin={{ top: 10, right: 8, left: -16, bottom: 8 }}>
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: axisTickColor, fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={{ stroke: gridStroke }}
                  minTickGap={22}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fill: axisTickColor, fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[2, 8]}
                  tick={{ fill: axisTickColor, fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `M${v}`}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as { month: string; count: number; maxMag: number; avgMag: number };
                    return (
                      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-md p-2.5 text-xs shadow-sm font-mono tabular-nums">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{row.month}</div>
                        <div className="text-slate-600 dark:text-slate-300 mt-0.5">Events: {row.count}</div>
                        <div className="text-orange-700 dark:text-orange-400">Peak: M{row.maxMag.toFixed(1)}</div>
                        <div className="text-slate-500 dark:text-slate-400">Mean: M{row.avgMag.toFixed(2)}</div>
                      </div>
                    );
                  }}
                />
                <Bar
                  yAxisId="left"
                  dataKey="count"
                  name="Event count"
                  fill={isDark ? '#334155' : '#cbd5e1'}
                  radius={[2, 2, 0, 0]}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="maxMag"
                  name="Peak magnitude"
                  stroke="#ea580c"
                  strokeWidth={1.8}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Magnitude Class / Region Distribution */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800/80">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Event Breakdown
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {breakdownView === 'category'
                  ? 'Distribution across normalized Richter/Mw classes'
                  : 'Distribution by country or regional tectonic source'}
              </p>
            </div>
            <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
              <button
                type="button"
                onClick={() => setBreakdownView('category')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  breakdownView === 'category'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Magnitude
              </button>
              <button
                type="button"
                onClick={() => setBreakdownView('region')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  breakdownView === 'region'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Region
              </button>
            </div>
          </div>
          <div className="mt-4 h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={activeBreakdown}
                layout="vertical"
                margin={{ top: 6, right: 20, left: 16, bottom: 6 }}
              >
                <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fill: axisTickColor, fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={{ stroke: gridStroke }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={84}
                  tick={{ fill: isDark ? '#cbd5e1' : '#334155', fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(51,65,85,0.28)' : 'rgba(226,232,240,0.5)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as { name: string; count: number };
                    const pct = filteredEvents.length > 0 ? ((row.count / filteredEvents.length) * 100).toFixed(1) : '0.0';
                    return (
                      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-md p-2 text-xs shadow-sm font-mono tabular-nums">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{row.name}</div>
                        <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                          {row.count} events ({pct}%)
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="count" radius={[0, 3, 3, 0]} barSize={20}>
                  {activeBreakdown.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
}
