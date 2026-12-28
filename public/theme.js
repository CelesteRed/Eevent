// Runs before the first paint, so a saved theme never flashes the wrong colors.
try {
  const { theme, accent, vars } = JSON.parse(localStorage.getItem('eevent.look')) || {}
  const root = document.documentElement
  if (theme && theme !== 'system') root.dataset.theme = theme
  if (accent) root.dataset.accent = accent[0] === '#' ? 'custom' : accent
  for (const name in vars) root.style.setProperty(name, vars[name])
} catch {}
