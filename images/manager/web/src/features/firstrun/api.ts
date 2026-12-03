import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Authority = Schemas['AuthorityView']

export const authorityQuery = queryOptions({
    queryKey: ['authority'],
    queryFn: () => unwrap(api.GET('/api/network/authority')),
})

/** The target, and the manager's credential: unset keeps it, "" drops it. */
export const setBucket = (target: string, credentials?: string) =>
    unwrap(api.PUT('/api/network/bucket', {body: {target, credentials}}))

export const testBucket = () => unwrap(api.POST('/api/network/bucket/test'))

/** Pasted, both, or neither to have them made by the service. */
export const makeAuthority = (pasted?: {key: string; identity: string}) =>
    unwrap(api.POST('/api/network/authority', {body: pasted ?? {}}))

/** Whether the manager has published yet: until then the Overview carries the setup checklist. */
export const published = (machines: {expires_at?: number | null}[]) => machines.some((m) => m.expires_at != null)
