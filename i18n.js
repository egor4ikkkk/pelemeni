(() => {
  const key = 'pelmeni-clicker-language';
  const language = 'en';

  // Keep old saved language preferences from bringing back a removed locale.
  try { localStorage.removeItem(key); } catch {}

  function translate(text) {
    return text;
  }

  function apply() {
    document.documentElement.lang = language;
  }

  window.PelmeniI18n = {
    get language() { return language; },
    translate,
    apply
  };

  apply();
})();
