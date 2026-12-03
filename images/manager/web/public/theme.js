// The theme before the first paint, while the app still loads: the operator's choice (kept by the kit's theme
// provider under this key), else the system's.
try {
    const chosen = localStorage.getItem('morze-ui-theme')
    const light = chosen === 'light' || (chosen !== 'dark' && matchMedia('(prefers-color-scheme: light)').matches)
    document.documentElement.dataset.mzTheme = light ? 'light' : 'dark'
} catch {
    // Site data blocked: the default stays.
}
