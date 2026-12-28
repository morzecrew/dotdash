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
            queryClient.query({...authorityQuery, staleTime: 'static'}),
            queryClient.query({...backupsQuery, staleTime: 'static'}),
            queryClient.query({...machinesQuery, staleTime: 'static'}),
            queryClient.query({...devicesQuery, staleTime: 'static'}),
            queryClient.query({...groupsQuery, staleTime: 'static'}),
        ]),
    component: SetupChecklist,
})
