import {queryOptions, type QueryClient} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

import type {UpdateLine} from './updates'

export type NetworkView = Schemas['NetworkView']
export type NetworkEdit = Schemas['NetworkEdit']

export const networkQuery = queryOptions({
    queryKey: ['draft', 'network'],
    queryFn: () => unwrap(api.GET('/api/network')),
})

export const saveNetwork = (body: NetworkEdit) => unwrap(api.PUT('/api/network', {body}))

/** The network document as the service has it, for a save that changes one thing of it and leaves the rest. */
export const asEdit = ({
    subscription,
    ipv6,
    direct,
    subscription_refresh,
    cdn_extra,
    hold_updates,
    server_release,
    relay_release,
    canary_release,
    utility_release,
    app_release,
    through,
    once,
    auto_apply,
    valid_days,
    observe_every,
    update_minutes,
}: NetworkView): NetworkEdit => ({
    subscription,
    ipv6,
    direct,
    subscription_refresh,
    cdn_extra,
    hold_updates,
    server_release,
    relay_release,
    canary_release,
    utility_release,
    app_release,
    through,
    once,
    auto_apply,
    valid_days,
    observe_every,
    update_minutes,
})

/** Not now: the release the manager drafted for a line out of the draft, set aside until Draft it or a newer one. */
export const notNow = (kind: UpdateLine) => unwrap(api.POST('/api/updates/{kind}/not-now', {params: {path: {kind}}}))

/** Draft it: the release set aside for a line, in the draft at once. */
export const draftIt = (kind: UpdateLine) => unwrap(api.POST('/api/updates/{kind}/draft', {params: {path: {kind}}}))

/**
 * Every read a draft edit changes: the network's settings, groups, devices, pools and the Apply preview sit under
 * one key, so an edit refreshes them all.
 */
export const draftChanged = (queryClient: QueryClient) => queryClient.invalidateQueries({queryKey: ['draft']})

export type HintView = Schemas['HintView']

export const hintQuery = queryOptions({
    queryKey: ['hint'],
    queryFn: () => unwrap(api.GET('/api/network/hint')),
})

/** The line dotdash-utils' `register --hint` printed: needs a recent sign-in, as it is a credential. */
export const setHint = (account: string) => unwrap(api.PUT('/api/network/hint', {body: {account}}))

export const clearHint = () => unwrap(api.DELETE('/api/network/hint'))

/** The resolver relays syncing through their tunnel read the hint from, through it; null for their local one. */
export const setResolver = (resolver: string | null) =>
    unwrap(api.PUT('/api/network/hint/resolver', {body: {resolver}}))

export const testHint = () => unwrap(api.POST('/api/network/hint/test'))
