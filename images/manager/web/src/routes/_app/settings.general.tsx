import {createFileRoute} from '@tanstack/react-router'

import {networkQuery} from '@/features/network/api'
import {GeneralSettings} from '@/features/network/NetworkSettings'

export const Route = createFileRoute('/_app/settings/general')({
    loader: ({context: {queryClient}}) => queryClient.query({...networkQuery, staleTime: 'static'}),
    component: GeneralSettings,
})
