# Bengal Seismic Observatory

An interactive earthquake monitoring dashboard for Bangladesh and the surrounding region. It pairs live seismic bulletins from the **Bangladesh Meteorological Department (BMD)** with **544 Bangladesh upazila boundaries** for felt-area intensity modeling, animated timeline playback, interactive magnitude trend charts, and epicenter focal-depth analysis.

Built with **pure HTML, Bootstrap 5, jQuery, LeafletJS (with MapLibre GL vector tiles), and HighchartsJS** — no React, no Tailwind, and no custom stylesheet.

## Preview

![Bengal Seismic Observatory animated walkthrough](docs/screenshots/demo.gif)

## Screenshots

| Overview & KPIs | Cumulative Exposure Choropleth |
| :---: | :---: |
| ![Overview dashboard with live KPI cards and felt-area map](docs/screenshots/overview-map.png) | ![Cumulative seismic felt exposure across 544 Bangladesh upazilas](docs/screenshots/cumulative-map.png) |

| Dark Mode (Event Felt Area) | Magnitude Trend & Breakdown Charts |
| :---: | :---: |
| ![Dark mode map with estimated MMI felt-area intensity](docs/screenshots/dark-mode.png) | ![HighchartsJS magnitude trend, monthly activity, and breakdown charts](docs/screenshots/charts-trends.png) |

| Epicenter & Focal Depth Analysis Modal |
| :---: |
| ![Bootstrap 5 detail modal with USGS focal depth match and SVG tectonic cross-section](docs/screenshots/detail-modal.png) |

## Features

- **Animated Spatial Distribution Map (LeafletJS)**
  - Bangladesh upazila felt-area choropleth (`Event Felt Area` MMI intensity and `Cumulative Exposure` modes)
  - Multiple **OpenFreeMap vector tile basemaps** (Positron, Dark Matter, Liberty, Bright) plus Esri, OpenStreetMap, and OpenTopoMap raster fallbacks via `L.control.layers`
  - Animated seismic wave rings (`requestAnimationFrame`), Dhaka Agargaon bearing line, and click-to-inspect upazila summary panel
  - Timeline playback bar with Play/Pause, Prev/Next, Restart, timeline scrubber, speed controls (`0.5×`–`4×`), and `Trail only` mode
- **Interactive Analytics (HighchartsJS)**
  - Magnitude trends over time (`Last 30 Days`, `90 Days`, `1 Year`, `All Data`) with 3-event rolling mean and `M5.0` threshold plot line
  - Dual-axis monthly activity & peak magnitude chart
  - Event breakdown by normalized magnitude class or geographic region
  - Click any bar or point on the trend chart to open the detail modal
- **Detailed Epicenter & Depth Modal (Bootstrap 5)**
  - Decimal and DMS coordinates, distance and bearing from Dhaka BMD, and estimated Gutenberg–Richter seismic energy
  - Live **USGS ComCat** cross-match for observed focal depth (falls back to a labeled regional tectonic estimate when no match is found)
  - Inline SVG geological depth cross-section and top 8 closest Bangladesh upazilas with estimated MMI sensation
- **Catalog Table & Controls**
  - Responsive, searchable, sortable, and paginated bulletin catalog
  - Global magnitude (`All`, `< 4.0`, `4.0+`, `5.0+`, `6.0+`) and scope (`All Regional`, `Bangladesh Only`) filters
  - One-click CSV export and native Bootstrap 5 Light/Dark theme toggle (`data-bs-theme`)
- **Works Online & Offline**
  - All frontend libraries and fallback datasets are bundled locally in `public/vendor/` and `public/data/`

## Tech Stack

- **UI & Styling**: Pure [Bootstrap 5](https://getbootstrap.com/) (no custom CSS file or inline `<style>` tags)
- **DOM & Events**: [jQuery](https://jquery.com/)
- **Mapping**: [LeafletJS](https://leafletjs.com/) + [MapLibre GL JS](https://maplibre.org/) / `@maplibre/maplibre-gl-leaflet`
- **Charts**: [HighchartsJS](https://www.highcharts.com/)
- **Optional Server Proxy**: Node.js + Express (`server.ts`) for caching and CORS-free upazila GeoJSON delivery
- **Build Tool**: [Vite](https://vitejs.dev/)

## Data Sources

| Dataset | Source | Notes |
| --- | --- | --- |
| Earthquake bulletins | `https://mdass.bmd.gov.bd/siesdata/` | Live BMD feed (bundled fallback in `public/data/earthquakes-fallback.js`) |
| Upazila boundaries | `https://nlas.dls.gov.bd/assets/geojson/upazilaShape.json` | 544 administrative polygons (proxied or loaded from `public/data/upazilaShape.js`) |
| Focal depth cross-check | `https://earthquake.usgs.gov/fdsnws/event/1/query` | Matched within ±30 min / 160 km of each BMD event |
| Vector tile basemaps | [OpenFreeMap](https://openfreemap.org/) | Positron, Dark Matter, Liberty, and Bright styles |

> **Note:** BMD's public bulletin feed does not publish focal depth. When no matching global USGS event exists, a regional tectonic model depth estimate is displayed and clearly labeled.

## Getting Started

### Option 1: Open directly in a browser (`file://`)

No server or build step is required for basic local use. After downloading or cloning the repository, double-click:

- `index.html` (automatically redirects to `public/index.html` over `file://`), **or**
- `public/index.html` directly

In direct `file://` mode, the dashboard fetches live BMD and USGS data when online, uses bundled local libraries and the 544-feature upazila dataset (`public/data/upazilaShape.js`), and falls back to `public/data/earthquakes-fallback.js` if offline. Raster basemaps are used over `file://` (vector tiles require HTTP/HTTPS).

### Option 2: Run locally with Node.js (Recommended)

Requires **Node.js 18+**.

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. This starts `server.ts`, which serves `public/` and enables the cached API proxy routes and MapLibre GL vector tile basemaps.

### Production Build

```bash
npm run build
NODE_ENV=production npm start
```

Other available scripts:

```bash
npm run lint    # Type-check server/config files with tsc --noEmit
npm run clean   # Remove dist/ and build artifacts
```

## API Proxy Endpoints

When running through `server.ts`:

| Endpoint | Upstream | Cache TTL | Purpose |
| --- | --- | --- | --- |
| `GET /api/earthquakes` | BMD Seismic Feed | 5 min | Returns `{ source, fetchedAt, data }` (serves stale cache on upstream failure) |
| `GET /api/upazilas` | DLS GeoJSON | 24 hr | Proxies the 544-feature Bangladesh upazila GeoJSON without CORS issues |
| `GET /api/event-depth` | USGS ComCat | 6 hr | Query params: `lat`, `lon`, `mag`, `timeMs`; returns matched focal depth & metadata |

## Project Structure

```text
.
├── docs/
│   └── screenshots/                  # README animated preview GIF and UI screenshots
├── index.html                        # Root entry point (redirects to public/index.html on file://)
├── public/
│   ├── index.html                    # Standalone pure-Bootstrap dashboard page
│   ├── app.js                        # jQuery, LeafletJS, HighchartsJS & modal logic
│   ├── data/
│   │   ├── earthquakes-fallback.js   # Bundled BMD snapshot for offline fallback
│   │   └── upazilaShape.js           # Bundled 544-feature Bangladesh upazila GeoJSON
│   └── vendor/                       # Local Bootstrap, jQuery, Leaflet (+ icons), Highcharts & MapLibre assets
├── server.ts                         # Express proxy & static server (port 3000)
├── vite.config.ts                    # Vite build configuration
├── tsconfig.json                     # TypeScript configuration
└── package.json                      # Dependencies and npm scripts
```

## Security Notes

- Dynamic text in the UI, map tooltips, and catalog table is inserted with safe DOM text setters; Highcharts HTML tooltips escape all interpolated values.
- `/api/event-depth` strictly validates numeric query bounds (`lat`, `lon`, `mag`, `timeMs`) before querying the allowlisted `earthquake.usgs.gov` host.
- External detail links are verified to use `https://earthquake.usgs.gov` and open with `rel="noopener noreferrer"`.

## Attribution

- Seismic bulletin data: **Bangladesh Meteorological Department (BMD)**
- Administrative upazila boundaries: **Department of Livestock Services (DLS), Bangladesh**
- Focal depth cross-check: **U.S. Geological Survey (USGS) ComCat**
- Map tiles: **OpenFreeMap**, **OpenMapTiles**, **OpenStreetMap contributors**, **Esri**, **OpenTopoMap**
