import {createFileRoute} from '@tanstack/react-router'

import {UnlockPage} from '@/features/vault/UnlockPage'
import {requireState} from '@/features/vault/guard'

export const Route = createFileRoute('/unlock')({
    beforeLoad: ({context: {queryClient}}) => requireState(queryClient, 'locked'),
    component: UnlockPage,
})
