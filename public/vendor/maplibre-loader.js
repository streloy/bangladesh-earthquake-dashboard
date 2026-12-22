(function () {
  'use strict';
  try {
    import('/vendor/maplibre-gl.mjs')
      .then(function (maplibregl) {
        if (typeof maplibregl.setWorkerUrl === 'function') {
          maplibregl.setWorkerUrl('/vendor/maplibre-gl-worker.mjs');
        }
        window.maplibregl = maplibregl;
        var script = document.createElement('script');
        script.src = '/vendor/leaflet-maplibre-gl.js';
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
