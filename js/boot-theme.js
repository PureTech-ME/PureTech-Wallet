/**
 * PureTech Wallet - Instant Pre-Paint Theme & Direction Bootstrap
 * Externalized to allow strict Content-Security-Policy (script-src 'self') without inline scripts.
 */
(function () {
  try {
    var raw = localStorage.getItem('puretech_wallet_settings_v1') || localStorage.getItem('puretech_wallet_state_v1');
    var saved = raw ? JSON.parse(raw) : null;
    if (saved && saved.puretech_vault_v1) saved = null;
    var s = (saved && saved.settings) ? saved.settings : saved;
    if (s && s.lang && ['ar', 'en', 'es'].indexOf(s.lang) !== -1) {
      document.documentElement.lang = s.lang;
      document.documentElement.dir = s.lang === 'ar' ? 'rtl' : 'ltr';
    } else {
      var nav = (navigator.language || 'en').toLowerCase();
      var d = nav.indexOf('ar') === 0 ? 'ar' : (nav.indexOf('es') === 0 ? 'es' : 'en');
      document.documentElement.lang = d;
      document.documentElement.dir = d === 'ar' ? 'rtl' : 'ltr';
    }
    if (s && s.theme === 'light') {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light-theme');
      var meta = document.getElementById('metaThemeColor');
      if (meta) meta.setAttribute('content', '#F4F8F7');
    }
  } catch (e) {
    // Ignore storage bootstrap errors cleanly
  }
})();
