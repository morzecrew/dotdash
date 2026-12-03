import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import {defineConfig, globalIgnores} from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
    globalIgnores(['dist', 'playwright-report', 'test-results', 'src/routeTree.gen.ts', 'src/shared/api/schema.d.ts']),
    {
        files: ['**/*.{js,ts,tsx}'],
        extends: [js.configs.recommended, tseslint.configs.strict],
        languageOptions: {globals: globals.browser},
    },
    {
        // Playwright's `use` is a fixture, not a hook: React rules stay on the app.
        files: ['src/**/*.{ts,tsx}'],
        extends: [reactHooks.configs.flat.recommended],
    },
    {
        files: ['*.config.{js,ts}', 'e2e/**'],
        languageOptions: {globals: globals.node},
    },
])
