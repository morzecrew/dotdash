// First: its layer order has to come before the CSS any route's module imports, which would set the order otherwise.
import './styles.css'

import {MorzeThemeProvider, useMorzeTheme} from '@morze/ui'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createRouter, RouterProvider} from '@tanstack/react-router'
import {StrictMode, useLayoutEffect} from 'react'
import {createRoot} from 'react-dom/client'

import {StepUpProvider} from '@/features/auth/StepUp'
import {routeTree} from '@/routeTree.gen'
import {ApiError} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Problem} from '@/shared/ui/Problem'
import {Toaster} from '@/shared/ui/Toast'

const queryClient = new QueryClient({
    defaultOptions: {
        // The service is this page's own origin, on localhost or through a tunnel: the browser's `offline` (a sleep, a
        // VPN's reconnect) says nothing about reaching it. React Query's default would pause every request until an
        // `online` that may never come, and the UI would sit there until a reload.
        queries: {
            networkMode: 'always',
            // A 4xx answers the same way again: retry only what may be transient.
            retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status < 500),
        },
        mutations: {networkMode: 'always'},
    },
})

const router = createRouter({
    routeTree,
    context: {queryClient},
    defaultPreload: 'intent',
    defaultErrorComponent: ({error, reset}) => (
        <Problem
            error={error}
            onRetry={() => {
                reset()
                void router.invalidate()
            }}
        />
    ),
    defaultNotFoundComponent: () => <Problem title={en.errors.notFound} />,
})

declare module '@tanstack/react-router' {
    interface Register {
        router: typeof router
    }
}

/** The kit's theme class on <body>, where portalled dialogs and menus sit too, in step with @morze/ui's (theme.js). */
function KitTheme() {
    const dark = useMorzeTheme().resolvedTheme === 'dark'
    useLayoutEffect(() => {
        document.body.classList.toggle('theme-b', dark)
        document.body.classList.toggle('theme-light', !dark)
    }, [dark])
    return null
}

export function renderApp(root: HTMLElement) {
    createRoot(root).render(
        <StrictMode>
            <MorzeThemeProvider defaultTheme='system'>
                <KitTheme />
                <QueryClientProvider client={queryClient}>
                    <StepUpProvider>
                        <RouterProvider router={router} />
                    </StepUpProvider>
                    <Toaster />
                </QueryClientProvider>
            </MorzeThemeProvider>
        </StrictMode>,
    )
}
