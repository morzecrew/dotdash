import {createFileRoute} from '@tanstack/react-router'

import {checksQuery} from '@/features/checks/api'
import {ChecksPage} from '@/features/checks/ChecksPage'

export const Route = createFileRoute('/_app/checks')({
    loader: ({context: {queryClient}}) => queryClient.query({...checksQuery, staleTime: 'static'}),
    component: ChecksPage,
})
