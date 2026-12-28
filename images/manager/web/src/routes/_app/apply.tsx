import {createFileRoute} from '@tanstack/react-router'

import {applyQuery} from '@/features/apply/api'
import {ApplyPage} from '@/features/apply/ApplyPage'
import {networkQuery} from '@/features/network/api'

export const Route = createFileRoute('/_app/apply')({
    loader: ({context: {queryClient}}) =>
        Promise.all([
            queryClient.query({...applyQuery, staleTime: 'static'}),
            queryClient.query({...networkQuery, staleTime: 'static'}),
        ]),
    component: ApplyPage,
})
