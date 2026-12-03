import {createFileRoute} from '@tanstack/react-router'

import {backupsQuery} from '@/features/backups/api'
import {devicesQuery, groupsQuery} from '@/features/devices/api'
import {authorityQuery} from '@/features/firstrun/api'
import {SetupChecklist} from '@/features/firstrun/GettingStarted'
import {machinesQuery} from '@/features/machines/api'

/** The setup checklist on its own, after the first Publish too: the bucket and the authority stay here to change. */
export const Route = createFileRoute('/_app/start')({
    loader: ({context: {queryClient}}) =>
        Promise.all([
            queryClient.ensureQueryData(authorityQuery),
            queryClient.ensureQueryData(backupsQuery),
            queryClient.ensureQueryData(machinesQuery),
            queryClient.ensureQueryData(devicesQuery),
            queryClient.ensureQueryData(groupsQuery),
        ]),
    component: SetupChecklist,
})
