import {createFileRoute} from '@tanstack/react-router'

import {factorsQuery} from '@/features/auth/api'
import {LoginSettings} from '@/features/auth/LoginSettings'

export const Route = createFileRoute('/_app/settings/login')({
    loader: ({context: {queryClient}}) => queryClient.ensureQueryData(factorsQuery),
    component: LoginSettings,
})
