import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Check = Schemas['Check']

export const checksQuery = queryOptions({
    queryKey: ['checks'],
    queryFn: () => unwrap(api.GET('/api/checks')),
    refetchInterval: 60_000,
})
