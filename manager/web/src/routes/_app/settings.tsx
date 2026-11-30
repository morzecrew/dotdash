import {createFileRoute} from '@tanstack/react-router'

import {factorsQuery} from '@/features/auth/api'
import {SettingsPage} from '@/features/auth/SettingsPage'

export const Route = createFileRoute('/_app/settings')({
    loader: ({context: {queryClient}}) => queryClient.ensureQueryData(factorsQuery),
    component: SettingsPage,
})
