import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, MapPin, X } from 'lucide-react';
import type { DepthAnalysisResult, EarthquakeEvent, UpazilaCentroid } from '../types/seismic';
import {
  calculateMmi,
  describeMmi,
  formatDms,
  formatEnergyTnt,
  formatJoulesScientific,
  getMagnitudeStyle,
  haversineKm,
} from '../utils/seismic';

interface EventDetailModalProps {
  event: EarthquakeEvent | null;
  upazilaCentroids: UpazilaCentroid[];
  onClose: () => void;
  onLocateOnMap: (ev: EarthquakeEvent) => void;
  isDark: boolean;
}

function classifyDepth(depthKm: number): { label: string; description: string } {
  if (depthKm < 35) {
    return { label: 'Shallow Crustal (<35 km)', description: 'High surface shaking potential near the epicenter.' };
  }
  if (depthKm < 70) {
    return { label: 'Lower Crustal (35–70 km)', description: 'Broadly felt across basin sediments with moderate decay.' };
  }
  if (depthKm < 300) {
    return { label: 'Intermediate (70–300 km)', description: 'Typical of subducting slab bending; felt across wide regions.' };
  }
  return { label: 'Deep Focus (>300 km)', description: 'Deep lithospheric rupture; strongly attenuated at the surface.' };
}

export default function EventDetailModal({
  event,
  upazilaCentroids,
  onClose,
  onLocateOnMap,
  isDark,
}: EventDetailModalProps) {
  const [depthData, setDepthData] = useState<DepthAnalysisResult | null>(null);
  const [loadingDepth, setLoadingDepth] = useState(false);

  useEffect(() => {
    if (!event) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [event, onClose]);

  useEffect(() => {
    if (!event) {
      setDepthData(null);
      return;
    }

    let cancelled = false;
    setLoadingDepth(true);
    setDepthData(null);

    const params = new URLSearchParams({
      lat: String(event.latitude),
      lon: String(event.longitude),
      mag: String(event.magnitude),
      timeMs: String(event.timestampMs),
    });

    fetch(`/api/event-depth?${params.toString()}`)
      .then((res) => res.json())
      .then((data: DepthAnalysisResult) => {
        if (!cancelled) {
          setDepthData(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDepthData({ matched: false, source: 'Tectonic Model Estimate' });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDepth(false);
      });

    return () => {
      cancelled = true;
    };
  }, [event]);

  const effectiveDepthKm = depthData?.matched && typeof depthData.depthKm === 'number'
    ? depthData.depthKm
    : event?.estimatedDepthKm ?? 20;

  const topUpazilas = useMemo(() => {
    if (!event || upazilaCentroids.length === 0) return [];
    const ranked = upazilaCentroids.map((u) => {
      const distKm = haversineKm(event.latitude, event.longitude, u.lat, u.lon);
      const mmiVal = calculateMmi(event.magnitude, distKm, effectiveDepthKm);
      const mmi = describeMmi(mmiVal, isDark);
      return { upazila: u, distKm, mmiVal, mmi };
    });
    ranked.sort((a, b) => a.distKm - b.distKm);
    return ranked.slice(0, 8);
  }, [event, upazilaCentroids, effectiveDepthKm, isDark]);

  if (!event) return null;

  const style = getMagnitudeStyle(event.category);
  const depthInfo = classifyDepth(effectiveDepthKm);
  // Clamp visual depth axis for the SVG geological cross-section (0 to 120 km scale)
  const maxAxisDepth = Math.max(80, Math.ceil((effectiveDepthKm + 20) / 20) * 20);
  const hypocenterY = 44 + Math.min(1, effectiveDepthKm / maxAxisDepth) * 126;

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-detail-title"
    >
      <div
        className="relative w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-sm">
          <div>
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-2xl font-bold tabular-nums" style={{ color: style.color }}>
                M{event.magnitude.toFixed(1)}
              </span>
              <span className={`text-sm font-semibold ${style.textLight} ${style.textDark}`}>
                {event.category} Earthquake
              </span>
            </div>
            <h2
              id="event-detail-title"
              className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100 leading-snug"
            >
              {event.location}
            </h2>
            <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {event.dateTimeBst} BST · {event.isoUtc.replace('T', ' ').slice(0, 19)} UTC · Bulletin #{event.id}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close earthquake detail modal"
            className="p-2 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Primary Epicenter Coordinates & Energy Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Epicenter (Decimal)</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {event.latitude.toFixed(3)}°N
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {event.longitude.toFixed(3)}°E
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {formatDms(event.latitude, true)} · {formatDms(event.longitude, false)}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">From Dhaka BMD</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {event.distanceKm} <span className="text-xs font-normal text-slate-400">km</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {event.direction} ({Math.round(event.bearingDeg)}° azimuth)
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Focal Depth</div>
              {loadingDepth ? (
                <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Checking USGS…
                </div>
              ) : (
                <>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {effectiveDepthKm.toFixed(1)} <span className="text-xs font-normal text-slate-400">km</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {depthData?.matched ? 'USGS observed depth' : 'Regional model est.'}
                  </div>
                </>
              )}
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Seismic Energy</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatEnergyTnt(event.energyJoules)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {formatJoulesScientific(event.energyJoules)}
              </div>
            </div>
          </div>

          {/* Geological Cross-Section Depth Analysis */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Depth & Tectonic Cross-Section Analysis
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {depthInfo.label} · {event.tectonicZone}
                </p>
              </div>
              {depthData?.matched && depthData.url && (
                <a
                  href={depthData.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                >
                  USGS Record ({depthData.usgsId})
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {/* Inline SVG Lithosphere Depth Profile */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-[#0B1120]">
              <svg viewBox="0 0 640 190" className="w-full h-[175px] block" role="img" aria-label="Geological focal depth cross section">
                {/* Sky / surface band */}
                <rect x="0" y="0" width="640" height="44" fill={isDark ? '#0f172a' : '#e2e8f0'} />
                {/* Upper sedimentary crust (0–15 km) */}
                <rect
                  x="0"
                  y="44"
                  width="640"
                  height={(15 / maxAxisDepth) * 126}
                  fill={isDark ? '#1e293b' : '#cbd5e1'}
                />
                {/* Lower crystalline crust (15–38 km) */}
                <rect
                  x="0"
                  y={44 + (15 / maxAxisDepth) * 126}
                  width="640"
                  height={(23 / maxAxisDepth) * 126}
                  fill={isDark ? '#172033' : '#b8c4d4'}
                />
                {/* Upper mantle below Moho (38+ km) */}
                <rect
                  x="0"
                  y={44 + (38 / maxAxisDepth) * 126}
                  width="640"
                  height={190 - (44 + (38 / maxAxisDepth) * 126)}
                  fill={isDark ? '#111827' : '#94a3b8'}
                />

                {/* Surface ground line */}
                <line x1="0" y1="44" x2="640" y2="44" stroke={isDark ? '#64748b' : '#334155'} strokeWidth="1.5" />

                {/* Moho discontinuity dashed line (~38 km) */}
                <line
                  x1="0"
                  y1={44 + (38 / maxAxisDepth) * 126}
                  x2="640"
                  y2={44 + (38 / maxAxisDepth) * 126}
                  stroke={isDark ? '#475569' : '#475569'}
                  strokeDasharray="5 4"
                  strokeWidth="1"
                />

                {/* Epicenter marker at surface */}
                <line
                  x1="300"
                  y1="44"
                  x2="300"
                  y2={hypocenterY}
                  stroke={style.color}
                  strokeDasharray="3 3"
                  strokeWidth="1.5"
                />
                <polygon points="300,34 294,44 306,44" fill={style.color} />
                <text
                  x="312"
                  y="32"
                  fill={isDark ? '#e2e8f0' : '#0f172a'}
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  Epicenter (0 km)
                </text>

                {/* Hypocenter concentric energy rings */}
                <circle cx="300" cy={hypocenterY} r="28" fill={style.color} fillOpacity="0.12" stroke={style.color} strokeOpacity="0.35" strokeWidth="1" />
                <circle cx="300" cy={hypocenterY} r="15" fill={style.color} fillOpacity="0.22" stroke={style.color} strokeOpacity="0.6" strokeWidth="1.2" />
                <circle cx="300" cy={hypocenterY} r="6" fill={style.color} stroke="#ffffff" strokeWidth="1.5" />

                {/* Hypocenter label */}
                <text
                  x="336"
                  y={hypocenterY - 3}
                  fill={isDark ? '#f8fafc' : '#0f172a'}
                  fontSize="12"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                >
                  {effectiveDepthKm.toFixed(1)} km depth
                </text>
                <text
                  x="336"
                  y={hypocenterY + 12}
                  fill={isDark ? '#cbd5e1' : '#1e293b'}
                  fontSize="10"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {depthData?.matched ? 'USGS ComCat Hypocenter' : 'Estimated Regional Hypocenter'}
                </text>

                {/* Depth axis ticks on left */}
                {[0, 20, 40, 60, maxAxisDepth].filter((v, i, a) => a.indexOf(v) === i && v <= maxAxisDepth).map((d) => {
                  const y = 44 + (d / maxAxisDepth) * 126;
                  return (
                    <g key={d}>
                      <line x1="56" y1={y} x2="64" y2={y} stroke={isDark ? '#64748b' : '#334155'} strokeWidth="1" />
                      <text
                        x="50"
                        y={y + 3}
                        textAnchor="end"
                        fill={isDark ? '#94a3b8' : '#1e293b'}
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {d}km
                      </text>
                    </g>
                  );
                })}

                {/* Geological layer labels on right */}
                <text x="624" y={44 + (9 / maxAxisDepth) * 126} textAnchor="end" fill={isDark ? '#94a3b8' : '#334155'} fontSize="10">
                  Upper Crust
                </text>
                <text x="624" y={44 + (38 / maxAxisDepth) * 126 - 4} textAnchor="end" fill={isDark ? '#94a3b8' : '#1e293b'} fontSize="10">
                  Moho (~38 km)
                </text>
                <text x="624" y="172" textAnchor="end" fill={isDark ? '#64748b' : '#0f172a'} fontSize="10">
                  Upper Mantle
                </text>
              </svg>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {depthInfo.description}{' '}
              {depthData?.matched ? (
                <span>
                  Cross-matched with USGS ComCat (offset {depthData.offsetKm} km
                  {depthData.stations ? `, ${depthData.stations} seismic stations` : ''}
                  {depthData.azimuthalGap ? `, ${Math.round(depthData.azimuthalGap)}° gap` : ''}
                  {depthData.feltReports ? `, ${depthData.feltReports} citizen felt reports` : ''}).
                </span>
              ) : (
                <span>
                  BMD’s public bulletin feed does not publish focal depth directly; no matching global USGS event was found within ±30 min, so a regional tectonic depth ({event.estimatedDepthKm} km) is used for attenuation modeling.
                </span>
              )}
            </div>
          </div>

          {/* Nearest / Most Impacted Bangladesh Upazilas */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Closest Bangladesh Upazilas & Estimated Felt Intensity
            </h3>
            {topUpazilas.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Upazila boundaries still loading.</p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#0D131F] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 font-semibold">
                      <th className="py-2 px-3">Upazila</th>
                      <th className="py-2 px-3">Division</th>
                      <th className="py-2 px-3 text-right">Distance</th>
                      <th className="py-2 px-3">Est. MMI</th>
                      <th className="py-2 px-3">Expected Sensation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {topUpazilas.map(({ upazila, distKm, mmi }) => (
                      <tr key={upazila.pcod}>
                        <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {upazila.name}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {upazila.division}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {Math.round(distKm)} km
                        </td>
                        <td className="py-2 px-3 font-mono font-semibold tabular-nums whitespace-nowrap" style={{ color: mmi.color }}>
                          {mmi.roman} · {mmi.label}
                        </td>
                        <td className="py-2 px-3 text-slate-500 dark:text-slate-400">
                          {mmi.shaking}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* BMD Duty Officer Record */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <div className="space-y-0.5">
              <div>
                Reported by <span className="font-medium text-slate-800 dark:text-slate-200">{event.dfoName}</span> ({event.dfoDesignation})
              </div>
              <div className="font-mono tabular-nums">
                Bulletin time: {event.reportTime} · Uploaded: {event.timeUp}
                {event.rawCategory && event.rawCategory.toLowerCase() !== event.category.toLowerCase()
                  ? ` · Raw BMD label: "${event.rawCategory}"`
                  : ''}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onLocateOnMap(event);
                onClose();
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-700 text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
            >
              <MapPin className="w-3.5 h-3.5" />
              Focus on Map & Animate
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
