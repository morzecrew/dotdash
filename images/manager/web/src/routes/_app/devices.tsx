import {createFileRoute} from '@tanstack/react-router'

import {devicesQuery, groupsQuery, poolHostsQuery, poolsQuery} from '@/features/devices/api'
import {DevicesPage, readSearch} from '@/features/devices/DevicesPage'
import {networkQuery} from '@/features/network/api'

export const Route = createFileRoute('/_app/devices')({
    validateSearch: readSearch,
    loader: ({context: {queryClient}}) =>
        Promise.all([
            queryClient.ensureQueryData(groupsQuery),
            queryClient.ensureQueryData(devicesQuery),
            queryClient.ensureQueryData(poolsQuery),
            queryClient.ensureQueryData(poolHostsQuery),
            queryClient.ensureQueryData(networkQuery),
        ]),
    component: DevicesPage,
})
