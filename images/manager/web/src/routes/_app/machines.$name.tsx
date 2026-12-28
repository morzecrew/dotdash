import {createFileRoute} from '@tanstack/react-router'

import {machineQuery} from '@/features/machines/api'
import {MachinePage} from '@/features/machines/MachinePage'

export const Route = createFileRoute('/_app/machines/$name')({
    loader: ({context: {queryClient}, params}) =>
        queryClient.query({...machineQuery(params.name), staleTime: 'static'}),
    component: function Machine() {
        return <MachinePage name={Route.useParams().name} />
    },
})
