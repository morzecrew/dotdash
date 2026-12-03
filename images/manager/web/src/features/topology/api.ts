import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Topology = Schemas['Topology']

export const topologyQuery = queryOptions({
    queryKey: ['topology'],
    queryFn: () => unwrap(api.GET('/api/topology')),
    refetchInterval: 60_000,
})
