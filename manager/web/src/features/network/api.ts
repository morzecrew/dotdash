import {queryOptions, type QueryClient} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type NetworkView = Schemas['NetworkView']
export type NetworkEdit = Schemas['NetworkEdit']

export const networkQuery = queryOptions({
    queryKey: ['draft', 'network'],
    queryFn: () => unwrap(api.GET('/api/network')),
})

export const saveNetwork = (body: NetworkEdit) => unwrap(api.PUT('/api/network', {body}))

/**
 * Every read a draft edit changes: the network's settings, groups, devices, pools and the Apply preview sit under
 * one key, so an edit refreshes them all.
 */
export const draftChanged = (queryClient: QueryClient) => queryClient.invalidateQueries({queryKey: ['draft']})
