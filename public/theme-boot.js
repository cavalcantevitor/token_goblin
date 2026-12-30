/* Runs before first paint. Keep the resolution order aligned with src/state/theme-resolve.ts. */
(function () {
  var param = null;
  try {
    var searchTheme = new URLSearchParams(location.search).get('theme');
    var hashTheme = location.hash.indexOf('?') >= 0
      ? new URLSearchParams(location.hash.split('?')[1] || '').get('theme')
      : null;
    var raw = searchTheme || hashTheme;
    if (raw === 'light' || raw === 'dark') param = raw;
  } catch (e) {}

  var saved = null;
  try {
    var stored = localStorage.getItem('token-goblin-theme') || localStorage.getItem('llm-cost-v4-theme');
    if (stored === 'light' || stored === 'dark') saved = stored;
  } catch (e) {}

  var prefersDark = true;
  try {
    if (window.matchMedia) prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch (e) {}

  var theme = param || saved || (prefersDark ? 'dark' : 'light');
  var root = document.documentElement;
  root.setAttribute('data-theme', theme);
  var scheme = theme === 'light' ? 'only light' : 'dark';
  var color = theme === 'light' ? '#efeff3' : '#08080b';
  var schemeMeta = document.querySelector('meta[name="color-scheme"]');
  var colorMeta = document.querySelector('meta[name="theme-color"]');
  if (schemeMeta) schemeMeta.setAttribute('content', scheme);
  if (colorMeta) colorMeta.setAttribute('content', color);
})();
