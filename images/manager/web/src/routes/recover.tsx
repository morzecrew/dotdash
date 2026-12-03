import {createFileRoute} from '@tanstack/react-router'

import {RecoverPage} from '@/features/auth/RecoverPage'
import {requireState} from '@/features/vault/guard'

export const Route = createFileRoute('/recover')({
    beforeLoad: ({context: {queryClient}}) => requireState(queryClient, 'unlocked'),
    component: RecoverPage,
})
