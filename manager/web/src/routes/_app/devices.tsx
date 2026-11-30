import {createFileRoute} from '@tanstack/react-router'

import {devicesQuery, groupsQuery, poolsQuery} from '@/features/devices/api'
import {DevicesPage} from '@/features/devices/DevicesPage'

export const Route = createFileRoute('/_app/devices')({
    loader: ({context: {queryClient}}) =>
        Promise.all([
            queryClient.ensureQueryData(groupsQuery),
            queryClient.ensureQueryData(devicesQuery),
            queryClient.ensureQueryData(poolsQuery),
        ]),
    component: DevicesPage,
})
