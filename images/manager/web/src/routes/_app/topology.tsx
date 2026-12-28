import {createFileRoute} from '@tanstack/react-router'

import {topologyQuery} from '@/features/topology/api'
import {TopologyPage} from '@/features/topology/TopologyPage'

export const Route = createFileRoute('/_app/topology')({
    loader: ({context: {queryClient}}) => queryClient.query({...topologyQuery, staleTime: 'static'}),
    component: TopologyPage,
})
