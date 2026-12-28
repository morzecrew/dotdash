import {noop} from '@tanstack/react-query'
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
        void queryClient.query(checksQuery).catch(noop)
        void queryClient.query(deploymentsQuery).catch(noop)
        void queryClient.query(applyQuery).catch(noop)
        void queryClient.query(activityQuery).catch(noop)
        void queryClient.query(fleetHistoryQuery('day')).catch(noop)
        return Promise.all([
            queryClient.query({...machinesQuery, staleTime: 'static'}),
            queryClient.query({...groupsQuery, staleTime: 'static'}),
            queryClient.query({...devicesQuery, staleTime: 'static'}),
            queryClient.query({...networkQuery, staleTime: 'static'}),
            // The setup checklist's, until the first Publish.
            queryClient.query({...authorityQuery, staleTime: 'static'}),
            queryClient.query({...backupsQuery, staleTime: 'static'}),
        ])
    },
    component: OverviewPage,
})
