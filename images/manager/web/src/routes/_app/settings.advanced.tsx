import {createFileRoute} from '@tanstack/react-router'

import {hintQuery, networkQuery} from '@/features/network/api'
import {AdvancedSettings} from '@/features/network/NetworkSettings'

export const Route = createFileRoute('/_app/settings/advanced')({
    loader: ({context: {queryClient}}) => {
        void queryClient.prefetchQuery(hintQuery)
        return queryClient.ensureQueryData(networkQuery)
    },
    component: AdvancedSettings,
})
