import {createFileRoute} from '@tanstack/react-router'

import {devicesQuery, groupsQuery, poolHostsQuery, poolsQuery} from '@/features/devices/api'
import {DevicesPage, readSearch} from '@/features/devices/DevicesPage'
import {networkQuery} from '@/features/network/api'

export const Route = createFileRoute('/_app/devices')({
    validateSearch: readSearch,
    loader: ({context: {queryClient}}) =>
        Promise.all([
            queryClient.query({...groupsQuery, staleTime: 'static'}),
            queryClient.query({...devicesQuery, staleTime: 'static'}),
            queryClient.query({...poolsQuery, staleTime: 'static'}),
            queryClient.query({...poolHostsQuery, staleTime: 'static'}),
            queryClient.query({...networkQuery, staleTime: 'static'}),
        ]),
    component: DevicesPage,
})
