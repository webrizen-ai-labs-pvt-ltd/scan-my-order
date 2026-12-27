// Runs before the first paint, so a dark screen never flashes white while the app loads
(function () {
  var theme;
  try { theme = localStorage.getItem('smo-ops-theme'); } catch (e) { /* storage is off */ }
  if (theme !== 'dark' && theme !== 'light') theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.classList.add(theme);
})();
