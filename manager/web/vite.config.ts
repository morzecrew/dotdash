import tailwindcss from '@tailwindcss/vite'
import {tanstackRouter} from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import {fileURLToPath} from 'node:url'
import {defineConfig} from 'vitest/config'

/**
 * The service answers only `localhost:<its port>`, and refuses anything but a GET from another origin: the dev
 * server's proxy speaks to it as the page it serves would, with its Host and its Origin.
 */
const api = process.env.API_URL ?? 'http://localhost:8470'

export default defineConfig({
    plugins: [tanstackRouter({target: 'react', autoCodeSplitting: true}), react(), tailwindcss()],
    resolve: {
        alias: [
            {find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url))},
            // Radix's scroll lock without its <style> element, which the service's CSP refuses (scrollLock.ts).
            {
                find: /^react-remove-scroll-bar$/,
                replacement: fileURLToPath(new URL('./src/shared/ui/scrollLock.ts', import.meta.url)),
            },
        ],
    },
    server: {
        proxy: {'/api': {target: api, changeOrigin: true, headers: {origin: new URL(api).origin}}},
    },
    build: {
        // The service's CSP (default-src 'self') refuses data: URLs: every asset is a file.
        assetsInlineLimit: 0,
    },
    test: {
        environment: 'jsdom',
        // Stand-ins for what jsdom lacks and Radix calls: ResizeObserver, matchMedia, pointer capture.
        setupFiles: ['@morze/ui/testing/setup'],
        include: ['src/**/*.test.{ts,tsx}'],
    },
})
