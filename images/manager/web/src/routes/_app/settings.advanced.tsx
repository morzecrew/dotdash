import {createFileRoute} from '@tanstack/react-router'

import {cleanIpQuery} from '@/features/cleanip/api'
import {hintQuery, networkQuery} from '@/features/network/api'
import {AdvancedSettings} from '@/features/network/NetworkSettings'

export const Route = createFileRoute('/_app/settings/advanced')({
    loader: ({context: {queryClient}}) => {
        void queryClient.prefetchQuery(hintQuery)
        void queryClient.prefetchQuery(cleanIpQuery)
        return queryClient.ensureQueryData(networkQuery)
    },
    component: AdvancedSettings,
})
