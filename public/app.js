/* global $, L, Highcharts, bootstrap */
(function () {
  'use strict';

  var DAY_MS = 24 * 60 * 60 * 1000;
  var PAGE_SIZE = 18;
  var DHAKA_STATION = {
    name: 'BMD Agargaon Seismic Station',
    lat: 23.7798,
    lon: 90.3775
  };

  var DIVISION_BY_PREFIX = {
    '10': 'Barishal',
    '20': 'Chattogram',
    '30': 'Dhaka',
    '40': 'Khulna',
    '45': 'Mymensingh',
    '50': 'Rajshahi',
    '55': 'Rangpur',
    '60': 'Sylhet'
  };

  var BD_KEYWORDS = [
    'bangladesh', 'sylhet', 'dhaka', 'narsingdi', 'rangpur', 'dinajpur', 'rangamati',
    'bandarban', 'chittagong', 'chattogram', 'cox', 'habiganj', 'moulvibazar', 'sunamganj',
    'netrokona', 'mymensingh', 'tangail', 'gazipur', 'narayanganj', 'comilla', 'cumilla',
    'brahmanbaria', 'noakhali', 'feni', 'khulna', 'satkhira', 'jessore', 'jashore',
    'rajshahi', 'bogra', 'bogura', 'pabna', 'kushtia', 'barisal', 'barishal', 'panchagarh',
    'thakurgaon', 'kurigram', 'gaibandha', 'lalmonirhat', 'nilphamari', 'sherpur',
    'jamalpur', 'kishoreganj', 'manikganj', 'munshiganj', 'faridpur', 'madaripur',
    'shariatpur', 'gopalganj', 'khagrachari', 'khagrachhari', 'kaptai', 'belaichari',
    'belaichhari', 'juraichari', 'barkal', 'langadu', 'baghaichari', 'teknaf', 'ramu',
    'srimangal', 'sreemangal', 'jaflong', 'chhatak', 'kanaighat', 'jaintiapur', 'shibpur',
    'dohaar', 'dohar', 'ghorashal', 'madhabdi', 'bairab', 'bhairab', 'balarhat',
    'badarganj', 'phulbari', 'dfo name', 'sadar'
  ];

  // Application State
  var state = {
    isDark: false,
    allEvents: [],
    filteredEvents: [],
    chronologicalEvents: [],
    upazilas: null,
    upazilaCentroids: [],
    centroidMap: new Map(),
    cumulativeCounts: new Map(),
    maxCumulativeCount: 0,
    fetchedAt: null,
    magFilter: 'all',
    scopeFilter: 'all',
    searchQuery: '',
    sortKey: 'timestampMs',
    sortDir: 'desc',
    page: 1,
    activeEventId: null,
    modalEvent: null,
    selectedUpazila: null,
    choroplethMode: 'impact',
    showUpazilas: true,
    showEpicenters: true,
    showWaves: true,
    showStationLine: true,
    showTrailOnly: false,
    isPlaying: false,
    playbackIndex: 0,
    playbackSpeed: 1,
    playbackTimer: null,
    trendRange: '30d',
    breakdownView: 'category'
  };

  // Map & Chart Handles
  var map = null;
  var tileLayer = null;
  var baseLayersMap = {};
  var overlayGroups = {};
  var layerControl = null;
  var activeBaseName = null;
  var userPickedBase = false;
  var vectorEnabled = false;
  var upazilaLayer = null;
  var upazilaRenderer = null;
  var markersLayer = null;
  var overlayLayer = null;
  var waveLayer = null;
  var lineLayer = null;
  var upazilaContainerLayer = null;
  var trendChart = null;
  var monthlyChart = null;
  var breakdownChart = null;
  var trendPoints = [];
  var depthRequestToken = 0;
  var detailModalInstance = null;
  var waveAnimRaf = null;
  var waveRings = [];

  // ---------------------------------------------------------------------------
  // Geophysical & Parsing Utilities
  // ---------------------------------------------------------------------------
  function getDivisionName(pcod) {
    return DIVISION_BY_PREFIX[String(pcod || '').slice(0, 2)] || 'Bangladesh';
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371;
    var toRad = function (deg) { return (deg * Math.PI) / 180; };
    var dLat = toRad(lat2 - lat1);
    var dLon = toRad(lon2 - lon1);
    var a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function calculateBearingDeg(lat1, lon1, lat2, lon2) {
    var toRad = function (deg) { return (deg * Math.PI) / 180; };
    var toDeg = function (rad) { return (rad * 180) / Math.PI; };
    var dLon = toRad(lon2 - lon1);
    var y = Math.sin(dLon) * Math.cos(toRad(lat2));
    var x =
      Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
      Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  function compassFromBearing(deg) {
    var dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    return dirs[Math.round(deg / 22.5) % 16];
  }

  function parseCoordString(raw) {
    if (!raw) return null;
    var match = String(raw).trim().toUpperCase().match(/(-?\d+(?:\.\d+)?)\s*([NSEW])?/);
    if (!match) return null;
    var val = parseFloat(match[1]);
    if (!isFinite(val)) return null;
    if (match[2] === 'S' || match[2] === 'W') val = -Math.abs(val);
    return val;
  }

  function formatDms(deg, isLat) {
    var hemi = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
    var abs = Math.abs(deg);
    var d = Math.floor(abs);
    var mFull = (abs - d) * 60;
    var m = Math.floor(mFull);
    var s = ((mFull - m) * 60).toFixed(1);
    return d + '°' + String(m).padStart(2, '0') + '′' + String(s).padStart(4, '0') + '″ ' + hemi;
  }

  function classifyMagnitude(mag) {
    if (mag >= 7.0) return 'Major';
    if (mag >= 6.0) return 'Strong';
    if (mag >= 5.0) return 'Moderate';
    if (mag >= 4.0) return 'Light';
    if (mag >= 3.0) return 'Minor';
    return 'Micro';
  }

  function getMagnitudeColor(category) {
    switch (category) {
      case 'Major': return '#991b1b';
      case 'Strong': return '#dc2626';
      case 'Moderate': return '#ea580c';
      case 'Light': return '#d97706';
      case 'Minor': return '#0d9488';
      default: return '#0284c7';
    }
  }

  function inferTectonicProfile(lat, lon, mag) {
    if (lon >= 92.2 && lat >= 20.0 && lat <= 26.5) {
      return { zone: 'Indo-Burman Fold Belt / Subduction Zone', estimatedDepthKm: mag >= 5.0 ? 45 : 32 };
    }
    if (lat >= 26.8 && lon <= 91.5) {
      return { zone: 'Himalayan Frontal Thrust (Main Boundary Thrust)', estimatedDepthKm: mag >= 5.5 ? 18 : 15 };
    }
    if (lat >= 25.0 && lat <= 26.6 && lon >= 90.0 && lon <= 92.8) {
      return { zone: 'Dauki Fault / Shillong Plateau Margin', estimatedDepthKm: 22 };
    }
    if (lat >= 20.5 && lat <= 26.6 && lon >= 88.0 && lon <= 92.7) {
      return { zone: 'Bengal Basin / Madhupur-Sylhet Intracrustal Zone', estimatedDepthKm: 14 };
    }
    if (lat > 28.5) {
      return { zone: 'Tibetan Plateau Crustal Extension Zone', estimatedDepthKm: 10 };
    }
    return { zone: 'Regional South-East Asian Plate Margin', estimatedDepthKm: 25 };
  }

  function detectRegion(location, lat, lon) {
    var lower = String(location || '').toLowerCase();
    var foreignExplicit =
      lower.indexOf('myanmar') !== -1 || lower.indexOf('india') !== -1 ||
      lower.indexOf('nepal') !== -1 || lower.indexOf('china') !== -1 ||
      lower.indexOf('tibet') !== -1 || lower.indexOf('bhutan') !== -1 ||
      lower.indexOf('manipur') !== -1 || lower.indexOf('mizoram') !== -1 ||
      lower.indexOf('assam') !== -1 || lower.indexOf('meghalaya') !== -1 ||
      lower.indexOf('tripura') !== -1 || lower.indexOf('sikkim') !== -1 ||
      (lower.indexOf('bengal') !== -1 && lower.indexOf('west') !== -1) ||
      lower.indexOf('arunachal') !== -1 || lower.indexOf('nagaland') !== -1;

    if (lower.indexOf('myanmar') !== -1) return { regionGroup: 'Myanmar', isInsideBangladesh: false };
    if (lower.indexOf('nepal') !== -1) return { regionGroup: 'Nepal', isInsideBangladesh: false };
    if (lower.indexOf('tibet') !== -1 || lower.indexOf('china') !== -1) return { regionGroup: 'Tibet / China', isInsideBangladesh: false };
    if (lower.indexOf('bhutan') !== -1) return { regionGroup: 'Bhutan', isInsideBangladesh: false };

    var inBdBbox = lat >= 20.67 && lat <= 26.64 && lon >= 88.01 && lon <= 92.68;
    var hasBdKeyword = BD_KEYWORDS.some(function (k) { return lower.indexOf(k) !== -1; });

    if ((hasBdKeyword && !foreignExplicit) || (lower.indexOf('bangladesh') !== -1 && lower.indexOf('west bengal') === -1)) {
      return { regionGroup: 'Bangladesh', isInsideBangladesh: true };
    }
    if (foreignExplicit) return { regionGroup: 'India', isInsideBangladesh: false };
    if (inBdBbox) return { regionGroup: 'Bangladesh', isInsideBangladesh: true };
    return { regionGroup: 'Regional', isInsideBangladesh: false };
  }

  function parseBmdDateTimeBst(raw) {
    if (!raw) return null;
    var m = String(raw).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
    if (!m) return null;
    var utcMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 6, Number(m[5]), Number(m[6]));
    if (!isFinite(utcMs)) return null;
    return {
      cleanBst: m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] + ':' + m[6],
      dateKey: m[1] + '-' + m[2] + '-' + m[3],
      monthKey: m[1] + '-' + m[2],
      timestampMs: utcMs,
      isoUtc: new Date(utcMs).toISOString()
    };
  }

  function normalizeBmdEvents(rawList) {
    var seen = new Set();
    var events = [];
    for (var i = 0; i < rawList.length; i++) {
      var row = rawList[i] || {};
      var id = String(row.file_id || '').trim();
      var mag = parseFloat(String(row.magnitude || '').trim());
      var lat = parseCoordString(row.latitude);
      var lon = parseCoordString(row.longitude);
      var parsedTime = parseBmdDateTimeBst(row.date_time);
      if (!id || !isFinite(mag) || lat === null || lon === null || !parsedTime) continue;
      if (seen.has(id)) continue;
      seen.add(id);

      var rawLoc = String(row.location || '').trim();
      var location = (!rawLoc || rawLoc.toLowerCase() === 'dfo name')
        ? 'Unlabeled Bulletin (' + lat.toFixed(2) + '°N, ' + lon.toFixed(2) + '°E)'
        : rawLoc.replace(/\s+/g, ' ').replace(/,+/g, ', ').replace(/\s+,/g, ',');

      var calcDist = haversineKm(DHAKA_STATION.lat, DHAKA_STATION.lon, lat, lon);
      var parsedDist = parseFloat(String(row.distance || '').replace(/[^\d.]/g, ''));
      var distanceKm = (isFinite(parsedDist) && parsedDist > 0) ? Math.round(parsedDist) : Math.round(calcDist);
      var bearingDeg = calculateBearingDeg(DHAKA_STATION.lat, DHAKA_STATION.lon, lat, lon);
      var category = classifyMagnitude(mag);
      var region = detectRegion(location, lat, lon);
      var tectonic = inferTectonicProfile(lat, lon, mag);
      var energyJoules = Math.pow(10, 4.8 + 1.5 * mag);

      events.push({
        id: id,
        dateTimeBst: parsedTime.cleanBst,
        dateKey: parsedTime.dateKey,
        monthKey: parsedTime.monthKey,
        timestampMs: parsedTime.timestampMs,
        isoUtc: parsedTime.isoUtc,
        magnitude: mag,
        latitude: lat,
        longitude: lon,
        location: location,
        distanceKm: distanceKm,
        direction: String(row.distance_direction || '').trim().toUpperCase() || compassFromBearing(bearingDeg),
        bearingDeg: bearingDeg,
        category: category,
        rawCategory: String(row.category || '').trim(),
        regionGroup: region.regionGroup,
        isInsideBangladesh: region.isInsideBangladesh,
        dfoName: String(row.dfo_name || '').trim() || 'BMD Duty Officer',
        dfoDesignation: String(row.dfo_designation || '').trim() || 'Meteorologist',
        reportTime: String(row.report_time || '').trim() || '—',
        timeUp: String(row.timeUp || '').trim() || '—',
        energyJoules: energyJoules,
        estimatedDepthKm: tectonic.estimatedDepthKm,
        tectonicZone: tectonic.zone
      });
    }
    events.sort(function (a, b) { return b.timestampMs - a.timestampMs; });
    return events;
  }

  function calculateMmi(magnitude, distKm, depthKm) {
    var hypo = Math.sqrt(distKm * distKm + depthKm * depthKm);
    var raw = 1.5 * magnitude - 3.05 * Math.log10(Math.max(10, hypo)) + 3.15;
    return Math.max(1, Math.min(10, raw));
  }

  function describeMmi(mmiVal) {
    var r = Math.max(1, Math.min(10, Math.round(mmiVal)));
    if (r >= 8) return { roman: 'VIII+', label: 'Severe', color: '#7f1d1d', fillOpacity: 0.78, shaking: 'Heavy structural stress possible' };
    if (r === 7) return { roman: 'VII', label: 'Very Strong', color: '#b91c1c', fillOpacity: 0.72, shaking: 'Difficult to stand; minor damage' };
    if (r === 6) return { roman: 'VI', label: 'Strong', color: '#dc2626', fillOpacity: 0.64, shaking: 'Felt by all; heavy furniture moves' };
    if (r === 5) return { roman: 'V', label: 'Moderate', color: '#ea580c', fillOpacity: 0.56, shaking: 'Felt widely; light objects displaced' };
    if (r === 4) return { roman: 'IV', label: 'Light', color: '#f59e0b', fillOpacity: 0.46, shaking: 'Felt indoors; windows may rattle' };
    if (r === 3) return { roman: 'III', label: 'Weak', color: '#eab308', fillOpacity: 0.34, shaking: 'Noticeable indoors on upper floors' };
    if (r === 2) return { roman: 'II', label: 'Faint', color: state.isDark ? '#38bdf8' : '#0ea5e9', fillOpacity: 0.22, shaking: 'Felt by few people at rest' };
    return { roman: 'I', label: 'Imperceptible', color: state.isDark ? '#1e293b' : '#cbd5e1', fillOpacity: state.isDark ? 0.28 : 0.2, shaking: 'Instrumentally recorded only' };
  }

  function getCumulativeColor(count, maxCount) {
    if (count <= 0 || maxCount <= 0) return state.isDark ? '#1e293b' : '#e2e8f0';
    var ratio = count / maxCount;
    if (ratio >= 0.85) return '#991b1b';
    if (ratio >= 0.68) return '#dc2626';
    if (ratio >= 0.5) return '#ea580c';
    if (ratio >= 0.34) return '#f59e0b';
    if (ratio >= 0.18) return '#38bdf8';
    return state.isDark ? '#1e3a5f' : '#bae6fd';
  }

  function formatEnergyTnt(joules) {
    var tons = joules / 4.184e9;
    if (tons >= 1e6) return (tons / 1e6).toFixed(2) + ' Mt TNT';
    if (tons >= 1e3) return (tons / 1e3).toFixed(1) + ' kt TNT';
    if (tons >= 1) return tons.toFixed(1) + ' t TNT';
    return (tons * 1000).toFixed(0) + ' kg TNT';
  }

  function formatJoulesScientific(joules) {
    var exp = Math.floor(Math.log10(joules));
    var mantissa = joules / Math.pow(10, exp);
    return mantissa.toFixed(2) + ' × 10^' + exp + ' J';
  }

  function classifyDepth(depthKm) {
    if (depthKm < 35) return { label: 'Shallow Crustal (<35 km)', desc: 'High surface shaking potential near the epicenter.' };
    if (depthKm < 70) return { label: 'Lower Crustal (35–70 km)', desc: 'Broadly felt across basin sediments with moderate decay.' };
    if (depthKm < 300) return { label: 'Intermediate (70–300 km)', desc: 'Typical of subducting slab bending; felt across wide regions.' };
    return { label: 'Deep Focus (>300 km)', desc: 'Deep lithospheric rupture; strongly attenuated at the surface.' };
  }

  function extractUpazilaCentroids(geo) {
    var list = [];
    var features = geo.features || [];
    for (var i = 0; i < features.length; i++) {
      var f = features[i];
      var g = f.geometry;
      if (!g) continue;
      var latSum = 0, lonSum = 0, count = 0;
      var addRing = function (ring) {
        for (var j = 0; j < ring.length; j++) {
          var pt = ring[j];
          if (pt && pt.length >= 2 && isFinite(pt[0]) && isFinite(pt[1])) {
            lonSum += pt[0];
            latSum += pt[1];
            count += 1;
          }
        }
      };
      if (g.type === 'Polygon' && g.coordinates[0]) {
        addRing(g.coordinates[0]);
      } else if (g.type === 'MultiPolygon') {
        for (var p = 0; p < g.coordinates.length; p++) {
          if (g.coordinates[p][0]) addRing(g.coordinates[p][0]);
        }
      }
      if (count > 0) {
        var pcod = String((f.properties && f.properties.admin3Pcod) || '');
        list.push({
          pcod: pcod,
          name: String((f.properties && f.properties.admin3Name) || 'Unknown Upazila'),
          division: getDivisionName(pcod),
          lat: latSum / count,
          lon: lonSum / count
        });
      }
    }
    return list;
  }

  function isSafeUsgsUrl(raw) {
    if (typeof raw !== 'string') return null;
    try {
      var u = new URL(raw);
      return (u.protocol === 'https:' && u.hostname === 'earthquake.usgs.gov') ? u.toString() : null;
    } catch (_e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // State Helpers
  // ---------------------------------------------------------------------------
  function getActiveEvent() {
    if (!state.filteredEvents.length) return null;
    for (var i = 0; i < state.filteredEvents.length; i++) {
      if (state.filteredEvents[i].id === state.activeEventId) return state.filteredEvents[i];
    }
    return state.chronologicalEvents[state.playbackIndex] || state.filteredEvents[0];
  }

  function recomputeFilters() {
    var q = state.searchQuery.trim().toLowerCase();
    state.filteredEvents = state.allEvents.filter(function (ev) {
      if (state.scopeFilter === 'bangladesh' && !ev.isInsideBangladesh) return false;
      if (state.magFilter === 'lt4' && ev.magnitude >= 4.0) return false;
      if (state.magFilter === 'gte4' && ev.magnitude < 4.0) return false;
      if (state.magFilter === 'gte5' && ev.magnitude < 5.0) return false;
      if (state.magFilter === 'gte6' && ev.magnitude < 6.0) return false;
      if (q) {
        var hay = (ev.location + ' ' + ev.regionGroup + ' ' + ev.id + ' ' + ev.category + ' ' + ev.dfoName + ' ' + ev.dateKey).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    state.chronologicalEvents = state.filteredEvents.slice().sort(function (a, b) {
      return a.timestampMs - b.timestampMs;
    });

    if (state.chronologicalEvents.length === 0) {
      state.playbackIndex = 0;
      stopPlayback();
    } else if (state.playbackIndex >= state.chronologicalEvents.length) {
      state.playbackIndex = state.chronologicalEvents.length - 1;
    }

    recomputeCumulativeCounts();
  }

  function recomputeCumulativeCounts() {
    var counts = new Map();
    var max = 0;
    for (var i = 0; i < state.upazilaCentroids.length; i++) {
      var u = state.upazilaCentroids[i];
      var c = 0;
      for (var j = 0; j < state.filteredEvents.length; j++) {
        var ev = state.filteredEvents[j];
        var d = haversineKm(ev.latitude, ev.longitude, u.lat, u.lon);
        if (calculateMmi(ev.magnitude, d, ev.estimatedDepthKm) >= 3.0) c += 1;
      }
      counts.set(u.pcod, c);
      if (c > max) max = c;
    }
    state.cumulativeCounts = counts;
    state.maxCumulativeCount = max;
  }

  // ---------------------------------------------------------------------------
  // Theme Management
  // ---------------------------------------------------------------------------
  function applyTheme(dark) {
    state.isDark = !!dark;
    document.documentElement.setAttribute('data-bs-theme', state.isDark ? 'dark' : 'light');
    $('#events thead').toggleClass('table-dark', state.isDark).toggleClass('table-light', !state.isDark);
    $('#btn-export-csv').toggleClass('btn-light', state.isDark).toggleClass('btn-dark', !state.isDark);
    try {
      window.localStorage.setItem('bso-theme', state.isDark ? 'dark' : 'light');
    } catch (_e) { /* ignore */ }

    $('#theme-label').text(state.isDark ? 'Light Mode' : 'Dark Mode');
    $('#theme-icon').html(state.isDark
      ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
    );

    syncDefaultBasemapForTheme();
    renderUpazilaLayer();
    renderMapMarkers();
    renderMapOverlay();
    renderLegend();
    renderUpazilaInspector();
    renderCharts();
  }

  // ---------------------------------------------------------------------------
  // KPIs & Filter Status
  // ---------------------------------------------------------------------------
  function renderKpis() {
    var list = state.filteredEvents;
    $('#filter-count').text(list.length + ' of ' + state.allEvents.length + ' events shown');
    var hasFilters = state.magFilter !== 'all' || state.scopeFilter !== 'all' || state.searchQuery.trim() !== '';
    $('#btn-clear-filters').toggleClass('d-none', !hasFilters);
    $('#btn-export-csv').prop('disabled', list.length === 0);

    if (list.length === 0) {
      $('#kpi-total').text('0');
      $('#kpi-total-meta').text('No matching records');
      $('#kpi-peak').text('M0.0');
      $('#kpi-peak-meta').text('—');
      $('#kpi-last30').text('0');
      $('#kpi-last30-meta').text('—');
      $('#kpi-avg').text('M0.00');
      $('#kpi-avg-meta').text('—');
      return;
    }

    var sorted = state.chronologicalEvents;
    var earliest = sorted[0];
    var latest = sorted[sorted.length - 1];
    var peak = list[0];
    var sumMag = 0;
    var bdCount = 0;
    var cutoff30 = latest.timestampMs - 30 * DAY_MS;
    var last30 = 0;

    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      if (ev.magnitude > peak.magnitude) peak = ev;
      sumMag += ev.magnitude;
      if (ev.isInsideBangladesh) bdCount += 1;
      if (ev.timestampMs >= cutoff30) last30 += 1;
    }

    $('#kpi-total').text(String(list.length));
    $('#kpi-total-meta').text(earliest.dateKey.slice(0, 4) + '–' + latest.dateKey.slice(0, 4) + ' · ' + bdCount + ' inside Bangladesh');
    $('#kpi-peak').text('M' + peak.magnitude.toFixed(1));
    $('#kpi-peak-meta').text(peak.location);
    $('#kpi-last30').text(String(last30));
    $('#kpi-last30-meta').text('Latest: ' + latest.dateKey);
    $('#kpi-avg').text('M' + (sumMag / list.length).toFixed(2));
    var syncText = state.fetchedAt
      ? 'Synced ' + new Date(state.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : 'Live BMD source';
    $('#kpi-avg-meta').text(syncText);
  }

  // ---------------------------------------------------------------------------
  // Leaflet Spatial Map + Multiple Vector Tile Basemaps + Layer Control
  // ---------------------------------------------------------------------------
  function supportsWebGL() {
    try {
      var canvas = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
    } catch (_e) {
      return false;
    }
  }

  function createRasterBasemaps() {
    return {
      'Esri Light Gray': L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 16, attribution: 'Tiles &copy; Esri' }
      ),
      'Esri Dark Gray': L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 16, attribution: 'Tiles &copy; Esri' }
      ),
      'Esri Topographic': L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 18, attribution: 'Tiles &copy; Esri' }
      ),
      'Esri Satellite': L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 18, attribution: 'Imagery &copy; Esri' }
      ),
      'OpenStreetMap': L.tileLayer(
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }
      ),
      'OpenTopoMap': L.tileLayer(
        'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
        { maxZoom: 17, attribution: '&copy; OpenStreetMap &copy; OpenTopoMap' }
      )
    };
  }

  function createVectorBasemaps() {
    if (typeof L.maplibreGL !== 'function' || !window.maplibregl || !supportsWebGL()) {
      return {};
    }
    var opts = function (styleUrl) {
      return {
        style: styleUrl,
        interactive: false,
        className: 'pe-none',
        attribution: '&copy; OpenFreeMap &copy; OpenMapTiles &copy; OpenStreetMap'
      };
    };
    return {
      'Positron (Vector)': L.maplibreGL(opts('https://tiles.openfreemap.org/styles/positron')),
      'Dark Matter (Vector)': L.maplibreGL(opts('https://tiles.openfreemap.org/styles/dark')),
      'Liberty (Vector)': L.maplibreGL(opts('https://tiles.openfreemap.org/styles/liberty')),
      'Bright (Vector)': L.maplibreGL(opts('https://tiles.openfreemap.org/styles/bright'))
    };
  }

  function disableVectorPointerEvents(layer) {
    if (layer && typeof layer.getContainer === 'function') {
      var c = layer.getContainer();
      if (c && c.classList) c.classList.add('pe-none');
    }
  }

  function decorateLayerControl() {
    if (!layerControl) return;
    var container = layerControl.getContainer();
    if (!container) return;
    var baseList = container.querySelector('.leaflet-control-layers-base');
    if (baseList && !baseList.querySelector('[data-section-label]')) {
      var labels = Array.prototype.slice.call(baseList.querySelectorAll('label'));
      if (labels.length > 0 && vectorEnabled) {
        var vHeading = document.createElement('div');
        vHeading.setAttribute('data-section-label', '1');
        vHeading.className = 'small fw-semibold text-uppercase text-body-secondary mt-1 mb-1';
        vHeading.textContent = 'Vector Tile Basemaps';
        baseList.insertBefore(vHeading, labels[0]);

        var firstRaster = labels.find(function (lbl) {
          return (lbl.textContent || '').indexOf('(Vector)') === -1;
        });
        if (firstRaster) {
          var rHeading = document.createElement('div');
          rHeading.setAttribute('data-section-label', '1');
          rHeading.className = 'small fw-semibold text-uppercase text-body-secondary mt-2 mb-1';
          rHeading.textContent = 'Satellite & Reference';
          baseList.insertBefore(rHeading, firstRaster);
        }
      } else if (labels.length > 0) {
        var h = document.createElement('div');
        h.setAttribute('data-section-label', '1');
        h.className = 'small fw-semibold text-uppercase text-body-secondary mt-1 mb-1';
        h.textContent = 'Basemaps';
        baseList.insertBefore(h, labels[0]);
      }
    }
    var overlayList = container.querySelector('.leaflet-control-layers-overlays');
    if (overlayList && !overlayList.querySelector('[data-section-label]')) {
      var oHeading = document.createElement('div');
      oHeading.setAttribute('data-section-label', '1');
      oHeading.className = 'small fw-semibold text-uppercase text-body-secondary mt-1 mb-1';
      oHeading.textContent = 'Overlays';
      overlayList.insertBefore(oHeading, overlayList.firstChild);
    }
  }

  function setActiveBasemap(name) {
    if (!map || !baseLayersMap[name]) return;
    if (tileLayer && map.hasLayer(tileLayer)) {
      map.removeLayer(tileLayer);
    }
    tileLayer = baseLayersMap[name];
    activeBaseName = name;
    tileLayer.addTo(map);
    disableVectorPointerEvents(tileLayer);
    if (typeof tileLayer.bringToBack === 'function') {
      tileLayer.bringToBack();
    }
    // Keep Leaflet layer control radio button synced
    if (layerControl && typeof layerControl._update === 'function') {
      layerControl._update();
      decorateLayerControl();
    }
  }

  function syncDefaultBasemapForTheme() {
    if (!map || userPickedBase) return;
    var target = vectorEnabled
      ? (state.isDark ? 'Dark Matter (Vector)' : 'Positron (Vector)')
      : (state.isDark ? 'Esri Dark Gray' : 'Esri Light Gray');
    if (baseLayersMap[target] && activeBaseName !== target) {
      setActiveBasemap(target);
    }
  }

  function rebuildLayerControl() {
    if (!map) return;
    if (layerControl) {
      map.removeControl(layerControl);
      layerControl = null;
    }
    layerControl = L.control.layers(baseLayersMap, overlayGroups, {
      position: 'topleft',
      collapsed: true
    }).addTo(map);
    decorateLayerControl();
  }

  function upgradeToVectorBasemaps() {
    if (!map || vectorEnabled) return;
    var vectors = createVectorBasemaps();
    var vecKeys = Object.keys(vectors);
    if (!vecKeys.length) return;

    var prevBase = tileLayer;
    var prevName = activeBaseName;
    vectorEnabled = true;

    var combined = {};
    vecKeys.forEach(function (k) { combined[k] = vectors[k]; });
    Object.keys(baseLayersMap).forEach(function (k) { combined[k] = baseLayersMap[k]; });
    baseLayersMap = combined;

    rebuildLayerControl();

    if (!userPickedBase) {
      var target = state.isDark ? 'Dark Matter (Vector)' : 'Positron (Vector)';
      setActiveBasemap(target);
    } else if (prevName && baseLayersMap[prevName] === prevBase) {
      // Keep user's already-selected raster basemap active
      decorateLayerControl();
    }
    map.invalidateSize();
  }

  function initMap() {
    map = L.map('seismic-map', {
      center: [23.8, 90.4],
      zoom: 7,
      minZoom: 3,
      maxZoom: 18,
      preferCanvas: true,
      zoomControl: true
    });

    var pane = map.createPane('upazilaPane');
    pane.style.zIndex = '350';
    upazilaRenderer = L.canvas({ pane: 'upazilaPane', padding: 0.3 });

    // Dedicated overlay LayerGroups for two-way sync with L.control.layers
    upazilaContainerLayer = L.layerGroup().addTo(map);
    markersLayer = L.layerGroup().addTo(map);
    overlayLayer = L.layerGroup().addTo(map);
    waveLayer = L.layerGroup().addTo(map);
    lineLayer = L.layerGroup().addTo(map);

    overlayGroups = {
      'Bangladesh Upazilas': upazilaContainerLayer,
      'Epicenter Markers': markersLayer,
      'Seismic Wave Rings': waveLayer,
      'Dhaka Bearing Line': lineLayer
    };

    // Start immediately with guaranteed raster basemaps, then upgrade to vector tiles once MapLibre finishes loading
    baseLayersMap = createRasterBasemaps();
    rebuildLayerControl();
    setActiveBasemap(state.isDark ? 'Esri Dark Gray' : 'Esri Light Gray');

    // Handle basemap changes triggered via Layer Control
    map.on('baselayerchange', function (e) {
      tileLayer = e.layer;
      activeBaseName = e.name;
      userPickedBase = true;
      disableVectorPointerEvents(tileLayer);
      if (typeof tileLayer.bringToBack === 'function') {
        tileLayer.bringToBack();
      }
      decorateLayerControl();
    });

    // Two-way sync between Layer Control overlay checkboxes and toolbar buttons
    map.on('overlayadd', function (e) {
      if (e.layer === upazilaContainerLayer) {
        state.showUpazilas = true;
        $('#toggle-upazilas').addClass('active');
        renderUpazilaLayer();
      } else if (e.layer === markersLayer) {
        state.showEpicenters = true;
        $('#toggle-epicenters').addClass('active');
        renderMapMarkers();
      } else if (e.layer === waveLayer) {
        state.showWaves = true;
        $('#toggle-waves').addClass('active');
        renderMapOverlay();
      } else if (e.layer === lineLayer) {
        state.showStationLine = true;
        $('#toggle-line').addClass('active');
        renderMapOverlay();
      }
    });

    map.on('overlayremove', function (e) {
      if (e.layer === upazilaContainerLayer) {
        state.showUpazilas = false;
        $('#toggle-upazilas').removeClass('active');
      } else if (e.layer === markersLayer) {
        state.showEpicenters = false;
        $('#toggle-epicenters').removeClass('active');
      } else if (e.layer === waveLayer) {
        state.showWaves = false;
        $('#toggle-waves').removeClass('active');
      } else if (e.layer === lineLayer) {
        state.showStationLine = false;
        $('#toggle-line').removeClass('active');
      }
    });

    // Ensure tiles size properly once fonts/layout settle and on window resize
    setTimeout(function () { if (map) map.invalidateSize(); }, 120);
    setTimeout(function () { if (map) map.invalidateSize(); }, 500);
    $(window).on('resize.seismicMap', function () {
      if (map) map.invalidateSize();
    });

    // Upgrade to MapLibre GL vector tiles as soon as adapter is ready
    if (typeof L.maplibreGL === 'function' && window.maplibregl) {
      upgradeToVectorBasemaps();
    } else {
      window.addEventListener('maplibre:ready', upgradeToVectorBasemaps, { once: true });
    }
  }

  function renderUpazilaLayer() {
    if (!map || !state.upazilas || !upazilaContainerLayer) return;
    upazilaContainerLayer.clearLayers();
    upazilaLayer = null;
    if (!state.showUpazilas) return;

    var activeEvent = getActiveEvent();

    upazilaLayer = L.geoJSON(state.upazilas, {
      style: function (feature) {
        var pcod = String((feature && feature.properties && feature.properties.admin3Pcod) || '');
        var centroid = state.centroidMap.get(pcod);

        if (state.choroplethMode === 'cumulative') {
          var count = state.cumulativeCounts.get(pcod) || 0;
          return {
            renderer: upazilaRenderer,
            pane: 'upazilaPane',
            fillColor: getCumulativeColor(count, state.maxCumulativeCount),
            fillOpacity: count > 0 ? 0.56 : (state.isDark ? 0.25 : 0.22),
            color: state.isDark ? '#334155' : '#94a3b8',
            weight: 0.6
          };
        }

        if (activeEvent && centroid) {
          var d = haversineKm(activeEvent.latitude, activeEvent.longitude, centroid.lat, centroid.lon);
          var mmi = calculateMmi(activeEvent.magnitude, d, activeEvent.estimatedDepthKm);
          var info = describeMmi(mmi);
          return {
            renderer: upazilaRenderer,
            pane: 'upazilaPane',
            fillColor: info.color,
            fillOpacity: info.fillOpacity,
            color: state.isDark ? 'rgba(148,163,184,0.35)' : 'rgba(71,85,105,0.35)',
            weight: 0.55
          };
        }

        return {
          renderer: upazilaRenderer,
          pane: 'upazilaPane',
          fillColor: state.isDark ? '#1e293b' : '#cbd5e1',
          fillOpacity: 0.25,
          color: state.isDark ? '#334155' : '#94a3b8',
          weight: 0.5
        };
      },
      onEachFeature: function (feature, fLayer) {
        var pcod = String((feature.properties && feature.properties.admin3Pcod) || '');
        var name = String((feature.properties && feature.properties.admin3Name) || 'Upazila');
        var centroid = state.centroidMap.get(pcod);

        // Safe DOM-node tooltip builder (no HTML injection)
        fLayer.bindTooltip(function () {
          var box = document.createElement('div');
          var t = document.createElement('div');
          t.style.fontWeight = '600';
          t.textContent = name;
          box.appendChild(t);

          var sub = document.createElement('div');
          sub.style.opacity = '0.75';
          sub.style.fontSize = '11px';
          sub.textContent = (centroid ? centroid.division : 'Bangladesh') + ' · Code ' + pcod;
          box.appendChild(sub);

          var ev = getActiveEvent();
          var stat = document.createElement('div');
          stat.className = 'font-monospace mt-1 small';

          if (state.choroplethMode === 'cumulative') {
            stat.textContent = 'Felt events (MMI ≥ III): ' + (state.cumulativeCounts.get(pcod) || 0);
          } else if (ev && centroid) {
            var dist = haversineKm(ev.latitude, ev.longitude, centroid.lat, centroid.lon);
            var desc = describeMmi(calculateMmi(ev.magnitude, dist, ev.estimatedDepthKm));
            stat.textContent = 'MMI ' + desc.roman + ' (' + desc.label + ') · ' + Math.round(dist) + ' km';
          }
          box.appendChild(stat);
          return box;
        }, { sticky: true });

        fLayer.on({
          click: function () {
            if (centroid) {
              state.selectedUpazila = centroid;
              renderUpazilaInspector();
            }
          },
          mouseover: function (e) {
            e.target.setStyle({ weight: 1.8, color: state.isDark ? '#e2e8f0' : '#0f172a' });
          },
          mouseout: function (e) {
            upazilaLayer.resetStyle(e.target);
          }
        });
      }
    }).addTo(upazilaContainerLayer);
  }

  function renderMapMarkers() {
    if (!markersLayer) return;
    markersLayer.clearLayers();
    if (!state.showEpicenters) return;

    var activeEvent = getActiveEvent();
    var list = (state.showTrailOnly && state.chronologicalEvents.length > 0)
      ? state.chronologicalEvents.slice(0, state.playbackIndex + 1)
      : state.filteredEvents;

    list.forEach(function (ev) {
      var color = getMagnitudeColor(ev.category);
      var isSelected = activeEvent && activeEvent.id === ev.id;
      var radius = Math.max(4.5, Math.min(18, Math.pow(ev.magnitude, 1.52) * 1.15));

      var marker = L.circleMarker([ev.latitude, ev.longitude], {
        radius: isSelected ? radius + 2.5 : radius,
        fillColor: color,
        color: isSelected ? (state.isDark ? '#f8fafc' : '#0f172a') : '#ffffff',
        weight: isSelected ? 2.5 : 1.1,
        opacity: isSelected ? 1 : 0.9,
        fillOpacity: isSelected ? 0.95 : 0.72
      });

      marker.bindTooltip(function () {
        var box = document.createElement('div');
        var top = document.createElement('div');
        top.style.fontWeight = '600';
        top.textContent = 'M' + ev.magnitude.toFixed(1) + ' · ' + ev.category;
        box.appendChild(top);

        var loc = document.createElement('div');
        loc.textContent = ev.location;
        box.appendChild(loc);

        var dt = document.createElement('div');
        dt.className = 'font-monospace small text-body-secondary';
        dt.textContent = ev.dateTimeBst + ' BST · ' + ev.distanceKm + ' km ' + ev.direction;
        box.appendChild(dt);

        var hint = document.createElement('div');
        hint.className = 'small text-body-secondary mt-1';
        hint.textContent = 'Click for depth & epicenter analysis';
        box.appendChild(hint);
        return box;
      }, { direction: 'top', offset: [0, -6] });

      marker.on('click', function () {
        selectEvent(ev);
        openDetailModal(ev);
      });

      marker.addTo(markersLayer);
    });
  }

  function stopWaveAnimation() {
    if (waveAnimRaf !== null) {
      cancelAnimationFrame(waveAnimRaf);
      waveAnimRaf = null;
    }
    waveRings = [];
  }

  function startWaveAnimation(activeEvent) {
    stopWaveAnimation();
    if (!waveLayer || !activeEvent || !state.showWaves) return;

    var color = getMagnitudeColor(activeEvent.category);
    var maxRadiusM = Math.max(45000, Math.min(260000, activeEvent.magnitude * 32000));
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var count = 3;
    var periodMs = 2400;

    for (var i = 0; i < count; i++) {
      var circle = L.circle([activeEvent.latitude, activeEvent.longitude], {
        radius: reduced ? maxRadiusM * (0.35 + i * 0.25) : 1000,
        color: color,
        weight: 2,
        opacity: reduced ? 0.45 : 0.85,
        fill: false,
        interactive: false
      }).addTo(waveLayer);
      waveRings.push({ layer: circle, phase: i / count });
    }

    if (reduced) return;

    var startTs = performance.now();
    var tick = function (now) {
      if (!state.showWaves || !waveLayer || !map || !map.hasLayer(waveLayer)) {
        stopWaveAnimation();
        return;
      }
      var elapsed = (now - startTs) % periodMs;
      var baseT = elapsed / periodMs;
      for (var j = 0; j < waveRings.length; j++) {
        var r = waveRings[j];
        var t = (baseT + r.phase) % 1;
        var eased = 1 - Math.pow(1 - t, 3);
        r.layer.setRadius(Math.max(1000, maxRadiusM * (0.12 + 0.88 * eased)));
        r.layer.setStyle({ opacity: Math.max(0, (1 - t) * 0.85) });
      }
      waveAnimRaf = requestAnimationFrame(tick);
    };
    waveAnimRaf = requestAnimationFrame(tick);
  }

  function renderMapOverlay() {
    if (!overlayLayer) return;
    overlayLayer.clearLayers();
    stopWaveAnimation();
    if (lineLayer) lineLayer.clearLayers();
    if (waveLayer) waveLayer.clearLayers();

    // Dhaka BMD reference station
    L.circleMarker([DHAKA_STATION.lat, DHAKA_STATION.lon], {
      radius: 4.5,
      fillColor: state.isDark ? '#38bdf8' : '#1d4ed8',
      color: '#ffffff',
      weight: 1.5,
      fillOpacity: 1
    }).bindTooltip(function () {
      var div = document.createElement('div');
      var t = document.createElement('div');
      t.className = 'fw-semibold';
      t.textContent = DHAKA_STATION.name;
      div.appendChild(t);
      var c = document.createElement('div');
      c.className = 'font-monospace small text-body-secondary';
      c.textContent = DHAKA_STATION.lat.toFixed(4) + '°N, ' + DHAKA_STATION.lon.toFixed(4) + '°E';
      div.appendChild(c);
      return div;
    }).addTo(overlayLayer);

    var activeEvent = getActiveEvent();
    if (!activeEvent) {
      $('#event-readout').addClass('d-none');
      return;
    }

    if (state.showStationLine && lineLayer) {
      L.polyline(
        [[DHAKA_STATION.lat, DHAKA_STATION.lon], [activeEvent.latitude, activeEvent.longitude]],
        {
          color: state.isDark ? '#60a5fa' : '#1d4ed8',
          weight: 1.5,
          dashArray: '5, 5',
          opacity: 0.72,
          interactive: false
        }
      ).addTo(lineLayer);
    }

    if (state.showWaves && waveLayer) {
      startWaveAnimation(activeEvent);
    }

    // Update top-right readout card
    var feltCount = 0;
    var maxMmi = 1;
    var strongestName = null;
    for (var i = 0; i < state.upazilaCentroids.length; i++) {
      var u = state.upazilaCentroids[i];
      var dist = haversineKm(activeEvent.latitude, activeEvent.longitude, u.lat, u.lon);
      var mmi = calculateMmi(activeEvent.magnitude, dist, activeEvent.estimatedDepthKm);
      if (mmi >= 3.0) feltCount += 1;
      if (mmi > maxMmi) {
        maxMmi = mmi;
        strongestName = u.name;
      }
    }

    $('#event-readout').removeClass('d-none');
    $('#readout-mag').text('M' + activeEvent.magnitude.toFixed(1)).css('color', getMagnitudeColor(activeEvent.category));
    $('#readout-cat').text(activeEvent.category);
    $('#readout-loc').text(activeEvent.location);

    var $meta = $('#readout-meta').empty();
    $meta.append($('<div>').text(activeEvent.dateTimeBst + ' BST'));
    $meta.append($('<div>').text(activeEvent.latitude.toFixed(2) + '°N, ' + activeEvent.longitude.toFixed(2) + '°E · ' + activeEvent.distanceKm + ' km ' + activeEvent.direction));
    var $felt = $('<div>').text('Est. felt upazilas (MMI ≥ III): ');
    $felt.append($('<strong class="text-body">').text(String(feltCount)));
    if (strongestName) $felt.append(document.createTextNode(' · Peak: ' + strongestName));
    $meta.append($felt);
  }

  function renderUpazilaInspector() {
    var u = state.selectedUpazila;
    if (!u) {
      $('#upazila-inspector').addClass('d-none');
      return;
    }
    $('#upazila-inspector').removeClass('d-none');
    $('#insp-name').text(u.name + ' Upazila');
    $('#insp-sub').text(u.division + ' Division · ' + u.pcod);
    var $stats = $('#insp-stats').empty();
    var ev = getActiveEvent();
    if (ev) {
      var dist = haversineKm(ev.latitude, ev.longitude, u.lat, u.lon);
      var desc = describeMmi(calculateMmi(ev.magnitude, dist, ev.estimatedDepthKm));
      $stats.append($('<div>').text('Distance from epicenter: ' + Math.round(dist) + ' km'));
      $stats.append($('<div>').text('Est. Intensity: MMI ' + desc.roman + ' (' + desc.label + ')'));
    }
    $stats.append($('<div>').text('Historical felt count (MMI ≥ III): ' + (state.cumulativeCounts.get(u.pcod) || 0)));
  }

  function renderLegend() {
    var $el = $('#map-legend').empty();
    var $body = $('<div class="card-body p-2">');
    if (state.choroplethMode === 'impact') {
      $body.append($('<div class="fw-semibold mb-1" style="font-size:0.72rem;">').text('Estimated Felt Intensity (MMI)'));
      var $items = $('<div class="d-flex flex-wrap align-items-center gap-2">');
      var entries = [
        { label: 'I–II Faint', color: state.isDark ? '#38bdf8' : '#0ea5e9' },
        { label: 'III Weak', color: '#eab308' },
        { label: 'IV Light', color: '#f59e0b' },
        { label: 'V Mod.', color: '#ea580c' },
        { label: 'VI Strong', color: '#dc2626' },
        { label: 'VII+ Severe', color: '#991b1b' }
      ];
      entries.forEach(function (item) {
        var $it = $('<span class="d-inline-flex align-items-center gap-1 text-body-secondary text-nowrap" style="font-size:0.7rem;">');
        $it.append($('<span class="d-inline-block rounded-1" style="width:10px;height:10px;">').css('background-color', item.color));
        $it.append(document.createTextNode(item.label));
        $items.append($it);
      });
      $body.append($items);
    } else {
      $body.append($('<div class="fw-semibold mb-1" style="font-size:0.72rem;">').text('Cumulative Felt Events (MMI ≥ III)'));
      var $ramp = $('<div class="d-flex align-items-center gap-2" style="font-size:0.7rem;">');
      $ramp.append($('<span class="font-monospace">').text('0'));
      var $bar = $('<div class="d-flex rounded-1 overflow-hidden" style="width:132px;height:10px;">');
      [state.isDark ? '#1e3a5f' : '#bae6fd', '#38bdf8', '#f59e0b', '#ea580c', '#dc2626', '#991b1b'].forEach(function (c) {
        $bar.append($('<span class="flex-fill">').css('background-color', c));
      });
      $ramp.append($bar);
      $ramp.append($('<span class="font-monospace">').text(String(state.maxCumulativeCount)));
      $body.append($ramp);
    }
    $el.append($body);
  }

  // ---------------------------------------------------------------------------
  // Timeline Playback
  // ---------------------------------------------------------------------------
  function renderPlaybackBar() {
    var total = state.chronologicalEvents.length;
    $('#timeline-scrubber').attr('max', Math.max(0, total - 1)).val(state.playbackIndex);
    $('#scrub-start').text(total ? state.chronologicalEvents[0].dateKey : '—');
    $('#scrub-end').text(total ? state.chronologicalEvents[total - 1].dateKey : '—');
    $('#playback-counter').text(total ? (state.playbackIndex + 1) + '/' + total : '0/0');
    $('#btn-prev').prop('disabled', total === 0 || state.playbackIndex <= 0);
    $('#btn-next').prop('disabled', total === 0 || state.playbackIndex >= total - 1);
    $('#btn-play').prop('disabled', total === 0);
    $('#btn-restart').prop('disabled', total === 0);
    $('#play-label').text(state.isPlaying ? 'Pause' : 'Play Timeline');
    $('#play-icon').html(state.isPlaying
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>'
      : '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>'
    );
  }

  function startPlayback() {
    var total = state.chronologicalEvents.length;
    if (!total) return;
    if (state.playbackIndex >= total - 1) {
      state.playbackIndex = 0;
      state.activeEventId = state.chronologicalEvents[0].id;
    }
    state.isPlaying = true;
    clearInterval(state.playbackTimer);
    var ms = Math.round(1400 / state.playbackSpeed);
    state.playbackTimer = setInterval(function () {
      if (state.playbackIndex + 1 >= state.chronologicalEvents.length) {
        stopPlayback();
        return;
      }
      setPlaybackIndex(state.playbackIndex + 1);
    }, ms);
    renderPlaybackBar();
    refreshMapView();
  }

  function stopPlayback() {
    state.isPlaying = false;
    if (state.playbackTimer) {
      clearInterval(state.playbackTimer);
      state.playbackTimer = null;
    }
    renderPlaybackBar();
  }

  function setPlaybackIndex(idx) {
    state.playbackIndex = Math.max(0, Math.min(idx, Math.max(0, state.chronologicalEvents.length - 1)));
    var ev = state.chronologicalEvents[state.playbackIndex];
    if (ev) state.activeEventId = ev.id;
    renderPlaybackBar();
    refreshMapView();
    renderTable();
  }

  function selectEvent(ev) {
    state.activeEventId = ev.id;
    var idx = state.chronologicalEvents.findIndex(function (e) { return e.id === ev.id; });
    if (idx >= 0) state.playbackIndex = idx;
    renderPlaybackBar();
    refreshMapView();
    renderTable();
  }

  function locateOnMap(ev) {
    stopPlayback();
    selectEvent(ev);
    if (map) {
      map.flyTo([ev.latitude, ev.longitude], ev.isInsideBangladesh ? 8 : Math.max(6, map.getZoom()), { duration: 0.7 });
    }
    var el = document.getElementById('spatial-map');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function refreshMapView() {
    renderUpazilaLayer();
    renderMapMarkers();
    renderMapOverlay();
    renderUpazilaInspector();
  }

  // ---------------------------------------------------------------------------
  // HighchartsJS Interactive Visualizations
  // ---------------------------------------------------------------------------
  function escapeHtml(raw) {
    return String(raw === undefined || raw === null ? '' : raw)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderCharts() {
    if (typeof Highcharts === 'undefined') return;

    var gridColor = state.isDark ? '#1e293b' : '#e2e8f0';
    var tickColor = state.isDark ? '#94a3b8' : '#64748b';
    var tooltipBg = state.isDark ? '#0f172a' : '#ffffff';
    var tooltipBorder = state.isDark ? '#334155' : '#cbd5e1';
    var tooltipText = state.isDark ? '#f1f5f9' : '#0f172a';
    var accentLine = state.isDark ? '#60a5fa' : '#1d4ed8';

    renderTrendChart(gridColor, tickColor, tooltipBg, tooltipBorder, tooltipText, accentLine);
    renderMonthlyChart(gridColor, tickColor, tooltipBg, tooltipBorder, tooltipText);
    renderBreakdownChart(gridColor, tickColor, tooltipBg, tooltipBorder, tooltipText);
  }

  function renderTrendChart(gridColor, tickColor, tooltipBg, tooltipBorder, tooltipText, accentLine) {
    var source = state.allEvents.slice().sort(function (a, b) { return a.timestampMs - b.timestampMs; });
    var latestMs = source.length ? source[source.length - 1].timestampMs : Date.now();
    var windowLabel = 'No data';
    var sliced = source;

    if (source.length > 0) {
      if (state.trendRange === 'all') {
        windowLabel = source[0].dateKey + ' to ' + source[source.length - 1].dateKey;
      } else {
        var days = state.trendRange === '30d' ? 30 : (state.trendRange === '90d' ? 90 : 365);
        var cutoff = latestMs - days * DAY_MS;
        sliced = source.filter(function (e) { return e.timestampMs >= cutoff; });
        windowLabel = new Date(cutoff).toISOString().slice(0, 10) + ' to ' + new Date(latestMs).toISOString().slice(0, 10);
      }
    }

    trendPoints = sliced.map(function (ev, idx, arr) {
      var start = Math.max(0, idx - 2);
      var sub = arr.slice(start, idx + 1);
      var sum = sub.reduce(function (s, item) { return s + item.magnitude; }, 0);
      return {
        label: (state.trendRange === 'all' || state.trendRange === '1y') ? ev.dateKey : ev.dateKey.slice(5),
        magnitude: ev.magnitude,
        movingAvg: Number((sum / sub.length).toFixed(2)),
        event: ev
      };
    });

    var maxM = sliced.length ? Math.max.apply(null, sliced.map(function (e) { return e.magnitude; })) : 0;
    var avgM = sliced.length ? sliced.reduce(function (s, e) { return s + e.magnitude; }, 0) / sliced.length : 0;
    $('#trend-summary').text(
      'Window: ' + windowLabel + ' · ' + sliced.length + ' events · Peak M' + maxM.toFixed(1) + ' · Mean M' + avgM.toFixed(2) +
      (state.trendRange === '30d' ? ' (anchored to latest BMD bulletin)' : '')
    );
    $('#btn-expand-90d').toggleClass('d-none', !(state.trendRange === '30d' && sliced.length <= 3));
    $('#trend-empty').toggleClass('d-none', trendPoints.length > 0);

    if (trendChart) {
      trendChart.destroy();
      trendChart = null;
    }
    if (!trendPoints.length) return;

    trendChart = Highcharts.chart('chart-trend', {
      chart: {
        height: 300,
        backgroundColor: 'transparent',
        style: { fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
        spacing: [14, 12, 8, 6],
        animation: { duration: 300 }
      },
      title: { text: null },
      credits: { enabled: false },
      legend: { enabled: false },
      xAxis: {
        categories: trendPoints.map(function (p) { return p.label; }),
        lineColor: gridColor,
        tickColor: gridColor,
        crosshair: { width: 1, color: tooltipBorder, dashStyle: 'ShortDash' },
        labels: {
          style: { color: tickColor, fontFamily: '"JetBrains Mono", monospace', fontSize: '10px' },
          autoRotation: [-45]
        }
      },
      yAxis: {
        min: 2,
        max: 8,
        title: { text: null },
        gridLineColor: gridColor,
        gridLineDashStyle: 'Dash',
        labels: {
          style: { color: tickColor, fontFamily: '"JetBrains Mono", monospace', fontSize: '11px' },
          formatter: function () { return 'M' + this.value; }
        },
        plotLines: [{
          value: 5,
          color: 'rgba(234, 88, 12, 0.6)',
          width: 1,
          dashStyle: 'Dash',
          zIndex: 4,
          label: {
            text: 'Moderate M5.0',
            align: 'right',
            x: -6,
            y: -5,
            style: {
              color: state.isDark ? '#fb923c' : '#c2410c',
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '10px'
            }
          }
        }]
      },
      tooltip: {
        shared: true,
        useHTML: true,
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderRadius: 6,
        shadow: false,
        formatter: function () {
          var idx = (this.points && this.points[0]) ? this.points[0].point.index : this.point.index;
          var pt = trendPoints[idx];
          if (!pt) return '';
          var c = getMagnitudeColor(pt.event.category);
          return '<div style="font-size:12px;line-height:1.45;color:' + tooltipText + ';">' +
            '<div style="font-family:JetBrains Mono,monospace;font-weight:700;color:' + c + ';">M' + pt.event.magnitude.toFixed(1) + ' · ' + escapeHtml(pt.event.category) + '</div>' +
            '<div style="font-weight:600;margin-top:2px;">' + escapeHtml(pt.event.location) + '</div>' +
            '<div style="font-family:JetBrains Mono,monospace;font-size:11px;color:' + tickColor + ';">' + escapeHtml(pt.event.dateTimeBst) + ' BST</div>' +
            '<div style="font-family:JetBrains Mono,monospace;font-size:11px;color:' + tickColor + ';">3-event mean: M' + pt.movingAvg.toFixed(2) + ' · ' + pt.event.distanceKm + ' km ' + escapeHtml(pt.event.direction) + '</div>' +
            '<div style="font-size:10px;opacity:0.65;margin-top:2px;">Click point for depth analysis</div>' +
            '</div>';
        }
      },
      plotOptions: {
        series: {
          cursor: 'pointer',
          point: {
            events: {
              click: function () {
                var pt = trendPoints[this.index];
                if (pt && pt.event) openDetailModal(pt.event);
              }
            }
          }
        },
        column: {
          borderWidth: 0,
          borderRadius: 3,
          maxPointWidth: state.trendRange === '30d' ? 30 : (state.trendRange === '90d' ? 18 : 9),
          groupPadding: 0.14,
          pointPadding: 0.05
        },
        spline: {
          lineWidth: 2,
          marker: {
            enabled: trendPoints.length <= 25,
            radius: 3.5,
            states: { hover: { enabled: true, radius: 5.5 } }
          }
        }
      },
      series: [
        {
          type: 'column',
          name: 'Magnitude',
          data: trendPoints.map(function (p) {
            return { y: p.magnitude, color: getMagnitudeColor(p.event.category) };
          })
        },
        {
          type: 'spline',
          name: '3-event rolling mean',
          color: accentLine,
          data: trendPoints.map(function (p) { return p.movingAvg; })
        }
      ]
    });
  }

  function renderMonthlyChart(gridColor, tickColor, tooltipBg, tooltipBorder, tooltipText) {
    var mapMonth = new Map();
    state.filteredEvents.forEach(function (ev) {
      var cur = mapMonth.get(ev.monthKey);
      if (!cur) {
        mapMonth.set(ev.monthKey, { month: ev.monthKey, count: 1, maxMag: ev.magnitude, sumMag: ev.magnitude });
      } else {
        cur.count += 1;
        cur.sumMag += ev.magnitude;
        if (ev.magnitude > cur.maxMag) cur.maxMag = ev.magnitude;
      }
    });
    var rows = Array.from(mapMonth.values()).sort(function (a, b) { return a.month.localeCompare(b.month); });

    if (monthlyChart) {
      monthlyChart.destroy();
      monthlyChart = null;
    }

    monthlyChart = Highcharts.chart('chart-monthly', {
      chart: {
        height: 260,
        backgroundColor: 'transparent',
        style: { fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
        spacing: [10, 6, 8, 4],
        animation: { duration: 280 }
      },
      title: { text: null },
      credits: { enabled: false },
      legend: { enabled: false },
      xAxis: {
        categories: rows.map(function (r) { return r.month; }),
        lineColor: gridColor,
        tickColor: gridColor,
        labels: {
          style: { color: tickColor, fontFamily: '"JetBrains Mono", monospace', fontSize: '10px' },
          step: Math.max(1, Math.ceil(rows.length / 8))
        }
      },
      yAxis: [
        {
          title: { text: null },
          allowDecimals: false,
          min: 0,
          gridLineColor: gridColor,
          gridLineDashStyle: 'Dash',
          labels: { style: { color: tickColor, fontFamily: '"JetBrains Mono", monospace', fontSize: '11px' } }
        },
        {
          title: { text: null },
          opposite: true,
          min: 2,
          max: 8,
          gridLineWidth: 0,
          labels: {
            style: { color: tickColor, fontFamily: '"JetBrains Mono", monospace', fontSize: '11px' },
            formatter: function () { return 'M' + this.value; }
          }
        }
      ],
      tooltip: {
        shared: true,
        useHTML: true,
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderRadius: 6,
        shadow: false,
        formatter: function () {
          var idx = (this.points && this.points[0]) ? this.points[0].point.index : 0;
          var r = rows[idx];
          if (!r) return '';
          var mean = (r.sumMag / r.count).toFixed(2);
          return '<div style="font-family:JetBrains Mono,monospace;font-size:11px;line-height:1.5;color:' + tooltipText + ';">' +
            '<div style="font-weight:700;">' + escapeHtml(r.month) + '</div>' +
            '<div style="color:' + tickColor + ';">Events: ' + r.count + '</div>' +
            '<div style="color:#ea580c;">Peak: M' + r.maxMag.toFixed(1) + '</div>' +
            '<div style="color:' + tickColor + ';">Mean: M' + mean + '</div>' +
            '</div>';
        }
      },
      plotOptions: {
        column: { borderWidth: 0, borderRadius: 2, groupPadding: 0.12 },
        spline: { lineWidth: 1.8, marker: { enabled: false, states: { hover: { enabled: true, radius: 4 } } } }
      },
      series: [
        {
          type: 'column',
          name: 'Events',
          yAxis: 0,
          color: state.isDark ? '#334155' : '#cbd5e1',
          data: rows.map(function (r) { return r.count; })
        },
        {
          type: 'spline',
          name: 'Peak magnitude',
          yAxis: 1,
          color: '#ea580c',
          data: rows.map(function (r) { return r.maxMag; })
        }
      ]
    });
  }

  function renderBreakdownChart(gridColor, tickColor, tooltipBg, tooltipBorder, tooltipText) {
    var data = [];
    if (state.breakdownView === 'category') {
      $('#breakdown-sub').text('Distribution across normalized Richter/Mw classes');
      var order = ['Micro', 'Minor', 'Light', 'Moderate', 'Strong', 'Major'];
      var counts = {};
      order.forEach(function (k) { counts[k] = 0; });
      state.filteredEvents.forEach(function (ev) { counts[ev.category] = (counts[ev.category] || 0) + 1; });
      data = order.map(function (name) {
        return { name: name, y: counts[name], color: getMagnitudeColor(name) };
      });
    } else {
      $('#breakdown-sub').text('Distribution by country or regional tectonic source');
      var regMap = new Map();
      state.filteredEvents.forEach(function (ev) {
        regMap.set(ev.regionGroup, (regMap.get(ev.regionGroup) || 0) + 1);
      });
      var palette = ['#1d4ed8', '#0284c7', '#0d9488', '#d97706', '#ea580c', '#64748b'];
      data = Array.from(regMap.entries())
        .sort(function (a, b) { return b[1] - a[1]; })
        .map(function (entry, idx) {
          return { name: entry[0], y: entry[1], color: palette[idx % palette.length] };
        });
    }

    if (breakdownChart) {
      breakdownChart.destroy();
      breakdownChart = null;
    }

    breakdownChart = Highcharts.chart('chart-breakdown', {
      chart: {
        height: 260,
        type: 'bar',
        backgroundColor: 'transparent',
        style: { fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
        spacing: [8, 16, 8, 4],
        animation: { duration: 280 }
      },
      title: { text: null },
      credits: { enabled: false },
      legend: { enabled: false },
      xAxis: {
        categories: data.map(function (d) { return d.name; }),
        lineWidth: 0,
        tickWidth: 0,
        labels: { style: { color: state.isDark ? '#cbd5e1' : '#334155', fontSize: '12px' } }
      },
      yAxis: {
        min: 0,
        allowDecimals: false,
        title: { text: null },
        gridLineColor: gridColor,
        gridLineDashStyle: 'Dash',
        labels: { style: { color: tickColor, fontFamily: '"JetBrains Mono", monospace', fontSize: '11px' } }
      },
      tooltip: {
        useHTML: true,
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderRadius: 6,
        shadow: false,
        formatter: function () {
          var val = this.y || 0;
          var pct = state.filteredEvents.length ? ((val / state.filteredEvents.length) * 100).toFixed(1) : '0.0';
          return '<div style="font-family:JetBrains Mono,monospace;font-size:11px;color:' + tooltipText + ';">' +
            '<div style="font-weight:700;">' + escapeHtml(this.key) + '</div>' +
            '<div style="color:' + tickColor + ';">' + val + ' events (' + pct + '%)</div>' +
            '</div>';
        }
      },
      plotOptions: {
        bar: { borderWidth: 0, borderRadius: 3, pointWidth: 18 }
      },
      series: [{
        name: 'Events',
        data: data
      }]
    });
  }

  // ---------------------------------------------------------------------------
  // Catalog Table (XSS-safe jQuery DOM nodes)
  // ---------------------------------------------------------------------------
  function renderTable() {
    var list = state.filteredEvents.slice();
    list.sort(function (a, b) {
      var cmp = state.sortKey === 'location'
        ? a.location.localeCompare(b.location)
        : a[state.sortKey] - b[state.sortKey];
      return state.sortDir === 'asc' ? cmp : -cmp;
    });

    var totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    var rows = list.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);

    $('#table-summary').text('Showing ' + list.length + ' recorded events · Click any row for depth & epicenter analysis');
    $('#page-info').text('Page ' + state.page + ' of ' + totalPages + ' (' + list.length + ' records)');
    $('#btn-page-prev').prop('disabled', state.page <= 1);
    $('#btn-page-next').prop('disabled', state.page >= totalPages);

    $('.sort-btn').each(function () {
      var key = $(this).data('sort');
      $(this).find('.sort-arrow').text(key === state.sortKey ? (state.sortDir === 'asc' ? '↑' : '↓') : '');
    });

    var $tbody = $('#table-body').empty();
    if (!rows.length) {
      $tbody.append($('<tr>').append($('<td colspan="7" class="text-center py-5 text-body-secondary">').text('No earthquakes match the active search or filters.')));
      return;
    }

    rows.forEach(function (ev) {
      var color = getMagnitudeColor(ev.category);
      var $tr = $('<tr>').css('cursor', 'pointer').toggleClass('table-active', ev.id === state.activeEventId);
      $tr.on('click', function () { openDetailModal(ev); });

      $tr.append($('<td class="font-monospace text-nowrap">').text(ev.dateTimeBst));
      $tr.append($('<td class="text-end font-monospace fw-semibold text-nowrap">').css('color', color).text(ev.magnitude.toFixed(1)));

      var $locTd = $('<td>');
      $locTd.append($('<div class="fw-medium text-truncate" style="max-width:280px;">').text(ev.location));
      $locTd.append($('<div class="text-body-secondary" style="font-size:0.72rem;">').text(ev.regionGroup + ' · ID ' + ev.id));
      $tr.append($locTd);

      $tr.append($('<td class="font-monospace text-body-secondary text-nowrap">').text(ev.latitude.toFixed(2) + '°N, ' + ev.longitude.toFixed(2) + '°E'));

      var $distTd = $('<td class="text-end font-monospace text-nowrap">').text(ev.distanceKm + ' km ');
      $distTd.append($('<span class="text-body-secondary">').text(ev.direction));
      $tr.append($distTd);

      $tr.append($('<td class="fw-semibold text-nowrap">').css('color', color).text(ev.category));

      var $btn = $('<button type="button" class="btn btn-outline-secondary btn-sm">').text('Locate');
      $btn.on('click', function (e) {
        e.stopPropagation();
        locateOnMap(ev);
      });
      $tr.append($('<td class="text-end text-nowrap">').append($btn));

      $tbody.append($tr);
    });
  }

  // ---------------------------------------------------------------------------
  // Detail Modal with Live USGS Depth Cross-Match + SVG Cross-Section
  // ---------------------------------------------------------------------------
  function buildDepthSvg(depthKm, color, labelText) {
    var maxAxisDepth = Math.max(80, Math.ceil((depthKm + 20) / 20) * 20);
    var hypoY = 44 + Math.min(1, depthKm / maxAxisDepth) * 126;
    var upperH = (15 / maxAxisDepth) * 126;
    var lowerY = 44 + upperH;
    var lowerH = (23 / maxAxisDepth) * 126;
    var mohoY = 44 + (38 / maxAxisDepth) * 126;

    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 640 190');
    svg.setAttribute('class', 'd-block w-100');
    svg.setAttribute('style', 'height:175px;');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Geological focal depth cross section');

    var addEl = function (tag, attrs, text) {
      var el = document.createElementNS(ns, tag);
      Object.keys(attrs).forEach(function (k) { el.setAttribute(k, String(attrs[k])); });
      if (text !== undefined) el.textContent = text;
      svg.appendChild(el);
      return el;
    };

    var d = state.isDark;
    addEl('rect', { x: 0, y: 0, width: 640, height: 44, fill: d ? '#0f172a' : '#e2e8f0' });
    addEl('rect', { x: 0, y: 44, width: 640, height: upperH, fill: d ? '#1e293b' : '#cbd5e1' });
    addEl('rect', { x: 0, y: lowerY, width: 640, height: lowerH, fill: d ? '#172033' : '#b8c4d4' });
    addEl('rect', { x: 0, y: mohoY, width: 640, height: 190 - mohoY, fill: d ? '#111827' : '#94a3b8' });

    addEl('line', { x1: 0, y1: 44, x2: 640, y2: 44, stroke: d ? '#64748b' : '#334155', 'stroke-width': 1.5 });
    addEl('line', { x1: 0, y1: mohoY, x2: 640, y2: mohoY, stroke: '#475569', 'stroke-dasharray': '5 4', 'stroke-width': 1 });

    addEl('line', { x1: 300, y1: 44, x2: 300, y2: hypoY, stroke: color, 'stroke-dasharray': '3 3', 'stroke-width': 1.5 });
    addEl('polygon', { points: '300,34 294,44 306,44', fill: color });
    addEl('text', { x: 312, y: 32, fill: d ? '#e2e8f0' : '#0f172a', 'font-size': 11, 'font-family': 'JetBrains Mono, monospace', 'font-weight': 600 }, 'Epicenter (0 km)');

    addEl('circle', { cx: 300, cy: hypoY, r: 28, fill: color, 'fill-opacity': 0.12, stroke: color, 'stroke-opacity': 0.35, 'stroke-width': 1 });
    addEl('circle', { cx: 300, cy: hypoY, r: 15, fill: color, 'fill-opacity': 0.22, stroke: color, 'stroke-opacity': 0.6, 'stroke-width': 1.2 });
    addEl('circle', { cx: 300, cy: hypoY, r: 6, fill: color, stroke: '#ffffff', 'stroke-width': 1.5 });

    addEl('text', { x: 336, y: hypoY - 3, fill: d ? '#f8fafc' : '#0f172a', 'font-size': 12, 'font-family': 'JetBrains Mono, monospace', 'font-weight': 700 }, depthKm.toFixed(1) + ' km depth');
    addEl('text', { x: 336, y: hypoY + 12, fill: d ? '#cbd5e1' : '#1e293b', 'font-size': 10, 'font-family': 'Plus Jakarta Sans, sans-serif' }, labelText);

    var ticks = [0, 20, 40, 60, maxAxisDepth].filter(function (v, idx, arr) { return arr.indexOf(v) === idx && v <= maxAxisDepth; });
    ticks.forEach(function (tk) {
      var ty = 44 + (tk / maxAxisDepth) * 126;
      addEl('line', { x1: 56, y1: ty, x2: 64, y2: ty, stroke: d ? '#64748b' : '#334155', 'stroke-width': 1 });
      addEl('text', { x: 50, y: ty + 3, 'text-anchor': 'end', fill: d ? '#94a3b8' : '#1e293b', 'font-size': 10, 'font-family': 'JetBrains Mono, monospace' }, tk + 'km');
    });

    addEl('text', { x: 624, y: 44 + (9 / maxAxisDepth) * 126, 'text-anchor': 'end', fill: d ? '#94a3b8' : '#334155', 'font-size': 10 }, 'Upper Crust');
    addEl('text', { x: 624, y: mohoY - 4, 'text-anchor': 'end', fill: d ? '#94a3b8' : '#1e293b', 'font-size': 10 }, 'Moho (~38 km)');
    addEl('text', { x: 624, y: 172, 'text-anchor': 'end', fill: d ? '#64748b' : '#0f172a', 'font-size': 10 }, 'Upper Mantle');

    return svg;
  }

  function renderModalUpazilas(ev, depthKm) {
    var $tbody = $('#modal-upazila-body').empty();
    if (!state.upazilaCentroids.length) {
      $tbody.append($('<tr>').append($('<td colspan="5" class="text-center text-body-secondary">').text('Upazila boundaries still loading.')));
      return;
    }
    var ranked = state.upazilaCentroids.map(function (u) {
      var dist = haversineKm(ev.latitude, ev.longitude, u.lat, u.lon);
      var mmi = describeMmi(calculateMmi(ev.magnitude, dist, depthKm));
      return { u: u, dist: dist, mmi: mmi };
    });
    ranked.sort(function (a, b) { return a.dist - b.dist; });
    ranked.slice(0, 8).forEach(function (item) {
      var $tr = $('<tr>');
      $tr.append($('<td class="fw-medium text-nowrap">').text(item.u.name));
      $tr.append($('<td class="text-body-secondary text-nowrap">').text(item.u.division));
      $tr.append($('<td class="font-monospace text-end text-nowrap">').text(Math.round(item.dist) + ' km'));
      $tr.append($('<td class="font-monospace fw-semibold text-nowrap">').css('color', item.mmi.color).text(item.mmi.roman + ' · ' + item.mmi.label));
      $tr.append($('<td class="text-body-secondary">').text(item.mmi.shaking));
      $tbody.append($tr);
    });
  }

  function openDetailModal(ev) {
    state.modalEvent = ev;
    var color = getMagnitudeColor(ev.category);
    var token = ++depthRequestToken;

    $('#modal-mag').text('M' + ev.magnitude.toFixed(1)).css('color', color);
    $('#modal-cat').text(ev.category + ' Earthquake').css('color', color);
    $('#modal-title').text(ev.location);
    $('#modal-time').text(ev.dateTimeBst + ' BST · ' + ev.isoUtc.replace('T', ' ').slice(0, 19) + ' UTC · Bulletin #' + ev.id);
    $('#modal-lat').text(ev.latitude.toFixed(3) + '°N');
    $('#modal-lon').text(ev.longitude.toFixed(3) + '°E');
    $('#modal-dms').text(formatDms(ev.latitude, true) + ' · ' + formatDms(ev.longitude, false));
    $('#modal-dist').text(ev.distanceKm + ' km');
    $('#modal-bearing').text(ev.direction + ' (' + Math.round(ev.bearingDeg) + '° azimuth)');
    $('#modal-energy-tnt').text(formatEnergyTnt(ev.energyJoules));
    $('#modal-energy-j').text(formatJoulesScientific(ev.energyJoules));
    $('#modal-depth').text('…');
    $('#modal-depth-source').text('Checking USGS…');
    $('#modal-usgs-link').addClass('d-none').removeAttr('href');

    var renderDepthState = function (depthKm, matched, res) {
      var dInfo = classifyDepth(depthKm);
      $('#modal-depth').text(depthKm.toFixed(1) + ' km');
      $('#modal-depth-source').text(matched ? 'USGS observed depth' : 'Regional model est.');
      $('#modal-tectonic-sub').text(dInfo.label + ' · ' + ev.tectonicZone);
      $('#modal-depth-svg').empty().append(buildDepthSvg(depthKm, color, matched ? 'USGS ComCat Hypocenter' : 'Estimated Regional Hypocenter'));

      if (matched && res) {
        var extra = 'offset ' + res.offsetKm + ' km';
        if (res.stations) extra += ', ' + res.stations + ' seismic stations';
        if (res.azimuthalGap) extra += ', ' + Math.round(res.azimuthalGap) + '° gap';
        if (res.feltReports) extra += ', ' + res.feltReports + ' citizen felt reports';
        $('#modal-depth-note').text(dInfo.desc + ' Cross-matched with USGS ComCat (' + extra + ').');
        var safeUrl = isSafeUsgsUrl(res.url);
        if (safeUrl) {
          $('#modal-usgs-label').text('USGS Record (' + (res.usgsId || 'view') + ')');
          $('#modal-usgs-link').attr('href', safeUrl).removeClass('d-none');
        }
      } else {
        $('#modal-depth-note').text(dInfo.desc + ' BMD’s public bulletin feed does not publish focal depth directly; no matching global USGS event was found within ±30 min, so a regional tectonic depth (' + ev.estimatedDepthKm + ' km) is used for attenuation modeling.');
      }
      renderModalUpazilas(ev, depthKm);
    };

    renderDepthState(ev.estimatedDepthKm, false, null);

    var $officer = $('#modal-officer').empty().text('Reported by ');
    $officer.append($('<strong class="text-body">').text(ev.dfoName));
    $officer.append(document.createTextNode(' (' + ev.dfoDesignation + ')'));
    var rawNote = (ev.rawCategory && ev.rawCategory.toLowerCase() !== ev.category.toLowerCase())
      ? ' · Raw BMD label: "' + ev.rawCategory + '"' : '';
    $('#modal-report-meta').text('Bulletin time: ' + ev.reportTime + ' · Uploaded: ' + ev.timeUp + rawNote);

    if (detailModalInstance) {
      detailModalInstance.show();
    } else if (typeof bootstrap !== 'undefined' && bootstrap.Modal) {
      detailModalInstance = bootstrap.Modal.getOrCreateInstance(document.getElementById('detail-modal'));
      detailModalInstance.show();
    }

    var isFileMode = window.location.protocol === 'file:';

    var fetchUsgsDirect = function () {
      var startIso = new Date(ev.timestampMs - 45 * 60 * 1000).toISOString();
      var endIso = new Date(ev.timestampMs + 45 * 60 * 1000).toISOString();
      var params = {
        format: 'geojson',
        starttime: startIso,
        endtime: endIso,
        minlatitude: Math.max(-90, ev.latitude - 2.0),
        maxlatitude: Math.min(90, ev.latitude + 2.0),
        minlongitude: Math.max(-180, ev.longitude - 2.0),
        maxlongitude: Math.min(180, ev.longitude + 2.0),
        minmagnitude: Math.max(0, ev.magnitude - 1.5)
      };
      $.getJSON('https://earthquake.usgs.gov/fdsnws/event/1/query', params).done(function (payload) {
        if (token !== depthRequestToken || !state.modalEvent || state.modalEvent.id !== ev.id) return;
        var features = (payload && Array.isArray(payload.features)) ? payload.features : [];
        var best = null;
        var bestScore = Infinity;
        features.forEach(function (f) {
          var coords = f.geometry && f.geometry.coordinates;
          var ft = f.properties && f.properties.time;
          if (!coords || coords.length < 3 || typeof ft !== 'number') return;
          var distKm = haversineKm(ev.latitude, ev.longitude, coords[1], coords[0]);
          var timeDiffMin = Math.abs(ft - ev.timestampMs) / 60000;
          var magDiff = Math.abs(((f.properties && f.properties.mag) || ev.magnitude) - ev.magnitude);
          var score = distKm + timeDiffMin * 6 + magDiff * 35;
          if (distKm <= 160 && timeDiffMin <= 30 && score < bestScore) {
            bestScore = score;
            best = f;
          }
        });
        if (best && best.geometry && best.geometry.coordinates) {
          renderDepthState(Number(best.geometry.coordinates[2].toFixed(1)), true, {
            matched: true,
            usgsId: best.id || null,
            url: best.properties && best.properties.url,
            feltReports: best.properties && best.properties.felt,
            stations: best.properties && best.properties.nst,
            azimuthalGap: best.properties && best.properties.gap,
            offsetKm: Number(haversineKm(ev.latitude, ev.longitude, best.geometry.coordinates[1], best.geometry.coordinates[0]).toFixed(1))
          });
        }
      });
    };

    if (isFileMode) {
      fetchUsgsDirect();
      return;
    }

    $.getJSON('/api/event-depth', {
      lat: ev.latitude,
      lon: ev.longitude,
      mag: ev.magnitude,
      timeMs: ev.timestampMs
    }).done(function (res) {
      if (token !== depthRequestToken || !state.modalEvent || state.modalEvent.id !== ev.id) return;
      if (res && res.matched && typeof res.depthKm === 'number') {
        renderDepthState(res.depthKm, true, res);
      }
    }).fail(function () {
      if (token !== depthRequestToken || !state.modalEvent || state.modalEvent.id !== ev.id) return;
      fetchUsgsDirect();
    });
  }

  function closeDetailModal() {
    state.modalEvent = null;
    if (detailModalInstance) detailModalInstance.hide();
  }

  // ---------------------------------------------------------------------------
  // CSV Export
  // ---------------------------------------------------------------------------
  function exportCsv() {
    var headers = [
      'File ID', 'Date Time (BST)', 'Date Time (UTC)', 'Magnitude', 'Category',
      'Location', 'Region', 'Latitude', 'Longitude', 'Distance from Dhaka (km)',
      'Direction', 'Estimated Depth (km)', 'Tectonic Zone', 'Report Time', 'Duty Officer'
    ];
    var esc = function (v) {
      var s = String(v === undefined || v === null ? '' : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    var lines = [headers.join(',')];
    state.filteredEvents.forEach(function (e) {
      lines.push([
        e.id, e.dateTimeBst, e.isoUtc, e.magnitude.toFixed(1), e.category,
        e.location, e.regionGroup, e.latitude.toFixed(3), e.longitude.toFixed(3),
        e.distanceKm, e.direction, e.estimatedDepthKm, e.tectonicZone, e.reportTime, e.dfoName
      ].map(esc).join(','));
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'bengal-seismic-bulletins-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ---------------------------------------------------------------------------
  // Data Fetching (Supports Express /api proxy, static hosting, & local file://)
  // ---------------------------------------------------------------------------
  function applyEarthquakeData(raw, fetchedAt) {
    state.allEvents = normalizeBmdEvents(Array.isArray(raw) ? raw : []);
    state.fetchedAt = fetchedAt || new Date().toISOString();
    if (state.allEvents.length > 0) {
      if (!state.activeEventId) state.activeEventId = state.allEvents[0].id;
      state.playbackIndex = state.allEvents.length - 1;
    }
    $('#kpi-loading').addClass('d-none');
    $('#kpi-grid').removeClass('d-none');
    recomputeAllAndRender();
  }

  function applyUpazilaData(geo) {
    if (!geo || !Array.isArray(geo.features)) return false;
    state.upazilas = geo;
    state.upazilaCentroids = extractUpazilaCentroids(geo);
    state.centroidMap = new Map();
    state.upazilaCentroids.forEach(function (c) { state.centroidMap.set(c.pcod, c); });
    $('#upazila-count-label').text(state.upazilaCentroids.length + ' Bangladesh upazilas');
    $('#footer-source').text('Upazila boundaries: DLS GeoJSON (' + state.upazilaCentroids.length + ' features) · Depth cross-check: USGS ComCat');
    recomputeCumulativeCounts();
    refreshMapView();
    return true;
  }

  function fetchBmdDirectOrFallback() {
    var directUrl = 'https://mdass.bmd.gov.bd/siesdata/?v=' + Date.now();
    $.getJSON(directUrl)
      .done(function (raw) {
        if (Array.isArray(raw) && raw.length > 0) {
          applyEarthquakeData(raw, new Date().toISOString());
        } else if (Array.isArray(window.__BMD_FALLBACK__)) {
          applyEarthquakeData(window.__BMD_FALLBACK__, new Date().toISOString());
        } else {
          $('#kpi-loading').addClass('d-none');
          $('#error-text').text('Could not load seismic bulletins from BMD.');
          $('#error-banner').removeClass('d-none');
        }
      })
      .fail(function (xhr) {
        if (Array.isArray(window.__BMD_FALLBACK__) && window.__BMD_FALLBACK__.length > 0) {
          applyEarthquakeData(window.__BMD_FALLBACK__, null);
        } else {
          $('#kpi-loading').addClass('d-none');
          var msg = (xhr && xhr.status) ? ('HTTP ' + xhr.status) : 'Network error';
          $('#error-text').text('Could not load live seismic bulletins (' + msg + ').');
          $('#error-banner').removeClass('d-none');
        }
      })
      .always(function () {
        $('#btn-refresh').prop('disabled', false);
        $('#refresh-spinner').addClass('d-none');
        $('#refresh-icon').removeClass('d-none');
      });
  }

  function loadEarthquakes(isManual) {
    if (isManual) {
      $('#btn-refresh').prop('disabled', true);
      $('#refresh-spinner').removeClass('d-none');
      $('#refresh-icon').addClass('d-none');
    } else {
      $('#kpi-loading').removeClass('d-none');
      $('#kpi-grid').addClass('d-none');
    }
    $('#error-banner').addClass('d-none');

    if (window.location.protocol === 'file:') {
      fetchBmdDirectOrFallback();
      return;
    }

    $.getJSON('/api/earthquakes')
      .done(function (json) {
        var raw = Array.isArray(json && json.data) ? json.data : [];
        applyEarthquakeData(raw, (json && json.fetchedAt) || new Date().toISOString());
        $('#btn-refresh').prop('disabled', false);
        $('#refresh-spinner').addClass('d-none');
        $('#refresh-icon').removeClass('d-none');
      })
      .fail(function () {
        fetchBmdDirectOrFallback();
      });
  }

  function loadUpazilas() {
    if (window.location.protocol === 'file:' && window.__UPAZILA_GEOJSON__) {
      applyUpazilaData(window.__UPAZILA_GEOJSON__);
      return;
    }

    $.getJSON('/api/upazilas')
      .done(function (geo) {
        if (!applyUpazilaData(geo) && window.__UPAZILA_GEOJSON__) {
          applyUpazilaData(window.__UPAZILA_GEOJSON__);
        }
      })
      .fail(function () {
        if (window.__UPAZILA_GEOJSON__) {
          applyUpazilaData(window.__UPAZILA_GEOJSON__);
        } else {
          $('#upazila-count-label').text('Boundaries unavailable');
        }
      });
  }

  function recomputeAllAndRender() {
    recomputeFilters();
    renderKpis();
    renderPlaybackBar();
    refreshMapView();
    renderCharts();
    renderTable();
  }

  // ---------------------------------------------------------------------------
  // Event Wiring & Boot
  // ---------------------------------------------------------------------------
  function bindEvents() {
    $('#btn-theme').on('click', function () { applyTheme(!state.isDark); });
    $('#btn-refresh, #btn-retry').on('click', function () { loadEarthquakes(true); });
    $('#btn-export-csv').on('click', exportCsv);

    $('#mag-filter-group').on('click', 'button', function () {
      $('#mag-filter-group button').removeClass('active');
      $(this).addClass('active');
      state.magFilter = $(this).data('mag');
      state.page = 1;
      recomputeAllAndRender();
    });

    $('#scope-filter-group').on('click', 'button', function () {
      $('#scope-filter-group button').removeClass('active');
      $(this).addClass('active');
      state.scopeFilter = $(this).data('scope');
      state.page = 1;
      recomputeAllAndRender();
    });

    $('#btn-clear-filters').on('click', function () {
      state.magFilter = 'all';
      state.scopeFilter = 'all';
      state.searchQuery = '';
      $('#mag-filter-group button').removeClass('active').filter('[data-mag="all"]').addClass('active');
      $('#scope-filter-group button').removeClass('active').filter('[data-scope="all"]').addClass('active');
      $('#table-search').val('');
      state.page = 1;
      recomputeAllAndRender();
    });

    $('#choropleth-mode-group').on('click', 'button', function () {
      $('#choropleth-mode-group button').removeClass('active');
      $(this).addClass('active');
      state.choroplethMode = $(this).data('mode');
      renderUpazilaLayer();
      renderLegend();
    });

    $('#toggle-upazilas').on('click', function () {
      state.showUpazilas = !state.showUpazilas;
      $(this).toggleClass('active', state.showUpazilas);
      if (map && upazilaContainerLayer) {
        if (state.showUpazilas) {
          if (!map.hasLayer(upazilaContainerLayer)) map.addLayer(upazilaContainerLayer);
          renderUpazilaLayer();
        } else if (map.hasLayer(upazilaContainerLayer)) {
          map.removeLayer(upazilaContainerLayer);
        }
      }
    });

    $('#toggle-waves').on('click', function () {
      state.showWaves = !state.showWaves;
      $(this).toggleClass('active', state.showWaves);
      if (map && waveLayer) {
        if (state.showWaves) {
          if (!map.hasLayer(waveLayer)) map.addLayer(waveLayer);
          renderMapOverlay();
        } else if (map.hasLayer(waveLayer)) {
          map.removeLayer(waveLayer);
        }
      }
    });

    $('#toggle-line').on('click', function () {
      state.showStationLine = !state.showStationLine;
      $(this).toggleClass('active', state.showStationLine);
      if (map && lineLayer) {
        if (state.showStationLine) {
          if (!map.hasLayer(lineLayer)) map.addLayer(lineLayer);
          renderMapOverlay();
        } else if (map.hasLayer(lineLayer)) {
          map.removeLayer(lineLayer);
        }
      }
    });

    $('#toggle-epicenters').on('click', function () {
      state.showEpicenters = !state.showEpicenters;
      $(this).toggleClass('active', state.showEpicenters);
      if (map && markersLayer) {
        if (state.showEpicenters) {
          if (!map.hasLayer(markersLayer)) map.addLayer(markersLayer);
          renderMapMarkers();
        } else if (map.hasLayer(markersLayer)) {
          map.removeLayer(markersLayer);
        }
      }
    });

    $('#btn-reset-map').on('click', function () {
      if (map) map.flyTo([23.8, 90.4], 7, { duration: 0.6 });
    });

    $('#btn-readout-inspect').on('click', function () {
      var ev = getActiveEvent();
      if (ev) openDetailModal(ev);
    });

    $('#btn-insp-close').on('click', function () {
      state.selectedUpazila = null;
      renderUpazilaInspector();
    });

    $('#btn-play').on('click', function () {
      if (state.isPlaying) stopPlayback();
      else startPlayback();
    });

    $('#btn-prev').on('click', function () {
      stopPlayback();
      setPlaybackIndex(state.playbackIndex - 1);
    });

    $('#btn-next').on('click', function () {
      stopPlayback();
      setPlaybackIndex(state.playbackIndex + 1);
    });

    $('#btn-restart').on('click', function () {
      stopPlayback();
      setPlaybackIndex(0);
    });

    $('#timeline-scrubber').on('input', function () {
      stopPlayback();
      setPlaybackIndex(Number($(this).val()));
    });

    $('#speed-group').on('click', 'button', function () {
      $('#speed-group button').removeClass('active');
      $(this).addClass('active');
      state.playbackSpeed = Number($(this).data('speed'));
      if (state.isPlaying) startPlayback();
    });

    $('#chk-trail-only').on('change', function () {
      state.showTrailOnly = $(this).is(':checked');
      renderMapMarkers();
    });

    $('#trend-range-group').on('click', 'button', function () {
      $('#trend-range-group button').removeClass('active');
      $(this).addClass('active');
      state.trendRange = $(this).data('range');
      renderCharts();
    });

    $('#btn-expand-90d').on('click', function () {
      state.trendRange = '90d';
      $('#trend-range-group button').removeClass('active').filter('[data-range="90d"]').addClass('active');
      renderCharts();
    });

    $('#breakdown-group').on('click', 'button', function () {
      $('#breakdown-group button').removeClass('active');
      $(this).addClass('active');
      state.breakdownView = $(this).data('view');
      renderCharts();
    });

    $('#table-search').on('input', function () {
      state.searchQuery = $(this).val();
      state.page = 1;
      recomputeAllAndRender();
    });

    $('.sort-btn').on('click', function () {
      var key = $(this).data('sort');
      if (state.sortKey === key) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortKey = key;
        state.sortDir = key === 'location' ? 'asc' : 'desc';
      }
      state.page = 1;
      renderTable();
    });

    $('#btn-page-prev').on('click', function () {
      if (state.page > 1) {
        state.page -= 1;
        renderTable();
      }
    });

    $('#btn-page-next').on('click', function () {
      state.page += 1;
      renderTable();
    });

    $('#detail-modal').on('hidden.bs.modal', function () {
      state.modalEvent = null;
    });
    $('#btn-modal-locate').on('click', function () {
      var ev = state.modalEvent;
      closeDetailModal();
      if (ev) locateOnMap(ev);
    });
  }

  $(function () {
    var saved = null;
    try { saved = window.localStorage.getItem('bso-theme'); } catch (_e) { /* ignore */ }
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    initMap();
    bindEvents();
    applyTheme(saved === 'dark' ? true : (saved === 'light' ? false : prefersDark));
    loadEarthquakes(false);
    loadUpazilas();
  });
})();
