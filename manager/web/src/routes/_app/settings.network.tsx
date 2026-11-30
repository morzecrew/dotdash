import {createFileRoute} from '@tanstack/react-router'

import {networkQuery} from '@/features/network/api'
import {NetworkSettings} from '@/features/network/NetworkSettings'

export const Route = createFileRoute('/_app/settings/network')({
    loader: ({context: {queryClient}}) => queryClient.ensureQueryData(networkQuery),
    component: NetworkSettings,
})
