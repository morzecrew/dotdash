import {createFileRoute, redirect} from '@tanstack/react-router'

import {AppShell} from '@/app/AppShell'
import {hasFactor, requireSession} from '@/features/auth/api'
import {requireState} from '@/features/vault/guard'

/** Unlocked, signed in, and with a login factor: a session without one (setup's, a recovery's) enrols first. */
export const Route = createFileRoute('/_app')({
    beforeLoad: async ({context: {queryClient}}) => {
        const status = await requireState(queryClient, 'unlocked')
        if (!hasFactor(await requireSession(queryClient))) throw redirect({to: '/setup'})
        return {version: status.version}
    },
    component: AppShell,
})
