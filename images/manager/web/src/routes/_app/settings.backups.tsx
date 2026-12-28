import {createFileRoute} from '@tanstack/react-router'

import {backupsQuery} from '@/features/backups/api'
import {BackupsSettings} from '@/features/backups/BackupsSettings'

export const Route = createFileRoute('/_app/settings/backups')({
    loader: ({context: {queryClient}}) => queryClient.query({...backupsQuery, staleTime: 'static'}),
    component: BackupsSettings,
})
