import {defineConfig, devices} from '@playwright/test'

/** The smoke runs the real service (e2e/service.ts) on a spare port, serving the production build. */
export default defineConfig({
    testDir: './e2e',
    forbidOnly: !!process.env.CI,
    workers: 1,
    timeout: 120_000,
    reporter: process.env.CI ? [['github'], ['html', {open: 'never'}]] : 'list',
    use: {trace: 'retain-on-failure'},
    projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
})
