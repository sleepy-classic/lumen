/* Applies the saved theme before first paint so the launch screen matches the app. */
(function () {
  try {
    var raw = localStorage.getItem('lumen.vars.v1');
    if (!raw) return;
    var data = JSON.parse(raw);
    var root = document.documentElement;
    if (data.vars) {
      for (var key in data.vars) {
        if (key.indexOf('--') === 0) root.style.setProperty(key, data.vars[key]);
      }
    }
    if (data.mode) root.setAttribute('data-lum', data.mode);
    if (data.theme) root.setAttribute('data-theme', data.theme);
    if (data.bg) root.style.backgroundColor = data.bg;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && data.bg) meta.setAttribute('content', data.bg);
  } catch (e) {
    /* first visit or blocked storage: default theme from CSS applies */
  }
})();
