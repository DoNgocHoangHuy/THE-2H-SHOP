/** Light / Dark (Trắng / Đen) theme manager persisted in localStorage. */
const THEME_KEY = 'the2h_theme';

export function getTheme() {
  const saved = localStorage.getItem(THEME_KEY) || localStorage.getItem('loamy_theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return 'light';
}

export function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  const root = document.documentElement;
  root.dataset.theme = t;
  root.style.colorScheme = t;
  const bg = t === 'dark' ? '#111316' : '#ece8e6';
  const fg = t === 'dark' ? '#ece8e6' : '#12161c';
  root.style.backgroundColor = bg;
  if (document.body) {
    document.body.style.backgroundColor = bg;
    document.body.style.color = fg;
  }
  localStorage.setItem(THEME_KEY, t);
  window.dispatchEvent(new CustomEvent('loamy:themechange', { detail: t }));
  return t;
}

export function toggleTheme() {
  return applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

export function initTheme() {
  return applyTheme(getTheme());
}
