import {createFileRoute} from '@tanstack/react-router'

import {SignInPage} from '@/features/auth/SignInPage'
import {requireState} from '@/features/vault/guard'

const WAYS = ['passkey', 'totp', 'code'] as const
export type Way = (typeof WAYS)[number]

export const Route = createFileRoute('/sign-in')({
    validateSearch: (search: Record<string, unknown>): {with?: Way} =>
        WAYS.includes(search.with as Way) ? {with: search.with as Way} : {},
    beforeLoad: ({context: {queryClient}}) => requireState(queryClient, 'unlocked'),
    component: SignInPage,
})
