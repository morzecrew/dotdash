import {createFileRoute} from '@tanstack/react-router'

import {applyQuery, deploymentsQuery} from '@/features/apply/api'
import {backupsQuery} from '@/features/backups/api'
import {checksQuery} from '@/features/checks/api'
import {devicesQuery, groupsQuery} from '@/features/devices/api'
import {authorityQuery} from '@/features/firstrun/api'
import {machinesQuery} from '@/features/machines/api'
import {networkQuery} from '@/features/network/api'
import {activityQuery, fleetHistoryQuery} from '@/features/overview/api'
import {OverviewPage} from '@/features/overview/OverviewPage'

export const Route = createFileRoute('/_app/overview')({
    loader: ({context: {queryClient}}) => {
        // Not waited for: the page shows without them, and fills in as they come.
        void queryClient.prefetchQuery(checksQuery)
        void queryClient.prefetchQuery(deploymentsQuery)
        void queryClient.prefetchQuery(applyQuery)
        void queryClient.prefetchQuery(activityQuery)
        void queryClient.prefetchQuery(fleetHistoryQuery('day'))
        return Promise.all([
            queryClient.ensureQueryData(machinesQuery),
            queryClient.ensureQueryData(groupsQuery),
            queryClient.ensureQueryData(devicesQuery),
            queryClient.ensureQueryData(networkQuery),
            // The setup checklist's, until the first Publish.
            queryClient.ensureQueryData(authorityQuery),
            queryClient.ensureQueryData(backupsQuery),
        ])
    },
    component: OverviewPage,
})
