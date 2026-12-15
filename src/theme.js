// Apply the saved color scheme before first paint. Store only a theme name.
(() => {
  'use strict';
  const root = document.documentElement;
  const key = 'otp-converter.theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const native = location.origin === 'https://otp.localhost' && window.chrome?.webview;
  let choice;
  try {
    const saved = native ? window.otpConverterTheme : localStorage.getItem(key);
    if (saved === 'light' || saved === 'dark') choice = saved;
  } catch {
    // A browser can deny storage access to local files.
  }

  function apply() {
    const theme = choice || (system.matches ? 'dark' : 'light');
    root.dataset.theme = theme;
    // Synchronize the native caption even when following the OS without saving a preference.
    if (native && document.readyState !== 'loading') native.postMessage('appearance:' + theme);
    for (const button of document.querySelectorAll('.theme button')) {
      button.setAttribute('aria-pressed', String(button.dataset.theme === theme));
    }
  }
  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    for (const button of document.querySelectorAll('.theme button')) {
      button.addEventListener('click', () => {
        choice = button.dataset.theme;
        apply();
        try {
          if (native) native.postMessage('theme:' + choice);
          else localStorage.setItem(key, choice);
        } catch {
          // Keep the choice in this window even if preferences cannot be saved.
        }
      });
    }
  });
})();
