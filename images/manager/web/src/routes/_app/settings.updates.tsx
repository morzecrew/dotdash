import {createFileRoute} from '@tanstack/react-router'

import {machinesQuery} from '@/features/machines/api'
import {networkQuery} from '@/features/network/api'
import {UpdatesSettings} from '@/features/network/NetworkSettings'

export const Route = createFileRoute('/_app/settings/updates')({
    loader: ({context: {queryClient}}) =>
        Promise.all([
            queryClient.query({...networkQuery, staleTime: 'static'}),
            queryClient.query({...machinesQuery, staleTime: 'static'}),
        ]),
    component: UpdatesSettings,
})
