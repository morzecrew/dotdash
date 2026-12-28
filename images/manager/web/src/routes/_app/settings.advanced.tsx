import {noop} from '@tanstack/react-query'
import {createFileRoute} from '@tanstack/react-router'

import {cleanIpQuery} from '@/features/cleanip/api'
import {hintQuery, networkQuery} from '@/features/network/api'
import {AdvancedSettings} from '@/features/network/NetworkSettings'

export const Route = createFileRoute('/_app/settings/advanced')({
    loader: ({context: {queryClient}}) => {
        void queryClient.query(hintQuery).catch(noop)
        void queryClient.query(cleanIpQuery).catch(noop)
        return queryClient.query({...networkQuery, staleTime: 'static'})
    },
    component: AdvancedSettings,
})
