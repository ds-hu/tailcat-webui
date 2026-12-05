/*
 * Runs before the stylesheet so the first paint already has the right theme and
 * language. Kept as a classic script on purpose: module scripts run after the
 * document is parsed, which would flash the wrong colours in dark mode.
 */
(function () {
  var root = document.documentElement;
  var theme = 'system';
  var lang = null;
  try {
    var storedTheme = window.localStorage.getItem('tailcat-webui.theme');
    if (storedTheme === 'light' || storedTheme === 'dark' || storedTheme === 'system') theme = storedTheme;
    var storedLang = window.localStorage.getItem('tailcat-webui.lang');
    if (storedLang === 'zh' || storedLang === 'en') lang = storedLang;
  } catch (error) {
    /* Storage is optional; the system preference still applies. */
  }
  var dark = theme === 'dark';
  if (theme === 'system' && typeof window.matchMedia === 'function') {
    dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  root.setAttribute('data-theme-mode', theme);
  if (lang === null) {
    var browser = (window.navigator && window.navigator.language) || '';
    lang = /^zh/i.test(browser) ? 'zh' : 'en';
  }
  root.setAttribute('lang', lang);
}());
