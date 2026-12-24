// CORDO Cheque :: theme.js  Light unless the owner chooses dark or automatic. Runs first, so the screen never flashes the wrong colour.
window.cqTheme = function () {
  var v = null; try { v = JSON.parse(localStorage.getItem('cq_theme')); } catch (e) {}
  var d = v === 'dark' || (v === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = d ? 'dark' : 'light'; document.querySelector('meta[name=theme-color]').content = d ? '#0f0f17' : '#f5f5f7';
};
cqTheme(); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', window.cqTheme);
