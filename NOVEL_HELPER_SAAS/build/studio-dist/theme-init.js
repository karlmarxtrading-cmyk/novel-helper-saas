// Runs before the app loads so the first paint already uses the right theme:
// the one chosen in Novel Helper (remembered on this device), otherwise the
// operating system's preference. External file so a strict CSP works.
;(function () {
  var theme = null
  try {
    var prefs = JSON.parse(localStorage.getItem('novel-helper:prefs') || 'null')
    var chosen = prefs && prefs.settings && prefs.settings.theme
    if (chosen === 'dark' || chosen === 'light') theme = chosen
  } catch (e) {
    /* storage unavailable or unreadable: fall back to the system preference */
  }
  try {
    if (!theme) theme = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
  } catch (e) {
    /* default theme */
  }
})()
