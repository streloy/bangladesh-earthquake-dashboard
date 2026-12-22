(function () {
  'use strict';
  // Browsers restrict ES module dynamic import() over file:// — keep raster/Esri/OSM basemaps in direct file mode
  if (window.location.protocol === 'file:') {
    return;
  }
  try {
    var baseUrl = new URL('./', (document.currentScript && document.currentScript.src) || window.location.href);
    import(new URL('maplibre-gl.mjs', baseUrl).toString())
      .then(function (maplibregl) {
        if (typeof maplibregl.setWorkerUrl === 'function') {
          maplibregl.setWorkerUrl(new URL('maplibre-gl-worker.mjs', baseUrl).toString());
        }
        window.maplibregl = maplibregl;
        var script = document.createElement('script');
        script.src = new URL('leaflet-maplibre-gl.js', baseUrl).toString();
        script.async = true;
        script.onload = function () {
          window.dispatchEvent(new CustomEvent('maplibre:ready'));
        };
        document.head.appendChild(script);
      })
      .catch(function () {
        // Gracefully remain on raster/Esri fallback basemaps if WebGL/ESM fails
      });
  } catch (_err) {
    // Gracefully remain on raster/Esri fallback basemaps
  }
})();
