import {createFileRoute, redirect} from '@tanstack/react-router'

import {hasFactor, requireSession} from '@/features/auth/api'
import {SetupPage} from '@/features/vault/SetupPage'
import {fetchStatus} from '@/features/vault/api'

/** First run: the vault, then the first login factor. A setup or recovery left without a factor comes back here. */
export const Route = createFileRoute('/setup')({
    beforeLoad: async ({context: {queryClient}}) => {
        const {state} = await fetchStatus(queryClient)
        if (state === 'locked') throw redirect({to: '/unlock'})
        if (state === 'setup') return {step: 'vault' as const}
        if (hasFactor(await requireSession(queryClient))) throw redirect({to: '/'})
        return {step: 'factor' as const}
    },
    component: function Setup() {
        return <SetupPage step={Route.useRouteContext().step} />
    },
})
