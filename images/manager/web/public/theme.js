// The theme before the first paint, while the app still loads: the operator's choice (kept by @morze/ui's theme
// provider under this key), else the system's. @morze/ui reads the attribute on <html>; the v2 kit, graphite or light,
// the class on <body>, where every portalled dialog and menu sits too (App.tsx keeps it in step).
try {
    const chosen = localStorage.getItem('morze-ui-theme')
    const light = chosen === 'light' || (chosen !== 'dark' && matchMedia('(prefers-color-scheme: light)').matches)
    document.documentElement.dataset.mzTheme = light ? 'light' : 'dark'
    document.body.classList.replace('theme-b', light ? 'theme-light' : 'theme-b')
} catch {
    // Site data blocked: the default stays.
}
