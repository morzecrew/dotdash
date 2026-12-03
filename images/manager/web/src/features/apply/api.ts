import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Preview = Schemas['Preview']
export type MachineChanges = Schemas['MachineChanges']
export type Sent = Schemas['Sent']

export const applyQuery = queryOptions({
    queryKey: ['draft', 'apply'],
    queryFn: () => unwrap(api.GET('/api/apply')),
})

/** Sends exactly the preview named; 409 manager.stale when the draft or the facts moved since. */
export const publish = (revision: number, digest: string) => unwrap(api.POST('/api/apply', {body: {revision, digest}}))

export const discardDraft = () => unwrap(api.DELETE('/api/draft'))

export const observeNow = () => unwrap(api.POST('/api/observe'))

export type Deployment = Schemas['Deployment']

/** The newest documents that went out, newest first, and what became of each machine's. */
export const deploymentsQuery = queryOptions({
    queryKey: ['deployments'],
    queryFn: () => unwrap(api.GET('/api/deployments')),
    refetchInterval: 60_000,
})
