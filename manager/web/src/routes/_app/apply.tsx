import {createFileRoute} from '@tanstack/react-router'

import {applyQuery} from '@/features/apply/api'
import {ApplyPage} from '@/features/apply/ApplyPage'
import {networkQuery} from '@/features/network/api'

export const Route = createFileRoute('/_app/apply')({
    loader: ({context: {queryClient}}) =>
        Promise.all([queryClient.ensureQueryData(applyQuery), queryClient.ensureQueryData(networkQuery)]),
    component: ApplyPage,
})
