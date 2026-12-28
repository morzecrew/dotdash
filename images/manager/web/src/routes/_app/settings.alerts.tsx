import {createFileRoute} from '@tanstack/react-router'

import {alertsQuery} from '@/features/alerts/api'
import {AlertsSettings} from '@/features/alerts/AlertsSettings'

export const Route = createFileRoute('/_app/settings/alerts')({
    loader: ({context: {queryClient}}) => queryClient.query({...alertsQuery, staleTime: 'static'}),
    component: AlertsSettings,
})
