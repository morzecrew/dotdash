import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Check = Schemas['Check']

export const checksQuery = queryOptions({
    queryKey: ['checks'],
    queryFn: () => unwrap(api.GET('/api/checks')),
    refetchInterval: 60_000,
})

/** One support snapshot, every field allowlisted, machines and groups by pseudonym: previewed, then saved. */
export const diagnosticsQuery = queryOptions({
    queryKey: ['diagnostics'],
    queryFn: () => unwrap(api.GET('/api/diagnostics')),
    staleTime: 0,
})
