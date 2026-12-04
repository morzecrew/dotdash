import {createFileRoute} from '@tanstack/react-router'

import {machinesQuery} from '@/features/machines/api'
import {networkQuery} from '@/features/network/api'
import {SettingsLayout} from '@/features/settings/SettingsLayout'

export const Route = createFileRoute('/_app/settings')({
    // The nav's "is out" mark: not waited for.
    loader: ({context: {queryClient}}) => {
        void queryClient.prefetchQuery(networkQuery)
        void queryClient.prefetchQuery(machinesQuery)
    },
    component: SettingsLayout,
})
