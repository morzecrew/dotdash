import {MorzeThemeProvider, Toaster} from '@morze/ui'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {createRouter, RouterProvider} from '@tanstack/react-router'
import {StrictMode} from 'react'
import {createRoot} from 'react-dom/client'

import {StepUpProvider} from '@/features/auth/StepUp'
import {routeTree} from '@/routeTree.gen'
import {ApiError} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Problem} from '@/shared/ui/Problem'

import './styles.css'

const queryClient = new QueryClient({
    defaultOptions: {
        // A 4xx answers the same way again: retry only what may be transient.
        queries: {retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status < 500)},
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

export function renderApp(root: HTMLElement) {
    createRoot(root).render(
        <StrictMode>
            <MorzeThemeProvider defaultTheme='system'>
                <QueryClientProvider client={queryClient}>
                    <StepUpProvider>
                        <RouterProvider router={router} />
                    </StepUpProvider>
                    <Toaster position='bottom-right' />
                </QueryClientProvider>
            </MorzeThemeProvider>
        </StrictMode>,
    )
}
