import {queryOptions, useMutation, useQueryClient} from '@tanstack/react-query'

import {api, errorText, unwrap, type Schemas} from '@/shared/api/client'
import {toast} from '@/shared/ui/Toast'

export type Device = Schemas['DeviceView']
export type Group = Schemas['GroupView']
export type Links = Schemas['Links']
export type PoolHost = Schemas['PoolHost']
export type Pools = Record<string, string[]>

export const devicesQuery = queryOptions({
    queryKey: ['draft', 'devices'],
    queryFn: () => unwrap(api.GET('/api/devices')),
})

export const groupsQuery = queryOptions({
    queryKey: ['draft', 'groups'],
    queryFn: () => unwrap(api.GET('/api/groups')),
})

export const poolsQuery = queryOptions({
    queryKey: ['draft', 'pools'],
    queryFn: () => unwrap(api.GET('/api/pools')),
})

/** What a pool can name beside devices: relays' and CDNs' hosts, from the facts and the draft's servers. */
export const poolHostsQuery = queryOptions({
    queryKey: ['draft', 'pool-hosts'],
    queryFn: () => unwrap(api.GET('/api/pools/hosts')),
})

export const addGroup = (name: string) => unwrap(api.POST('/api/groups', {body: {name}}))

export const removeGroup = (name: string) => unwrap(api.DELETE('/api/groups/{name}', {params: {path: {name}}}))

/** Its servers' direct, in place of the network's; null: the network's. */
export const editGroup = (name: string, direct: boolean | null) =>
    unwrap(api.PATCH('/api/groups/{name}', {params: {path: {name}}, body: {direct}}))

export const addDevice = (body: Schemas['NewDevice']) => unwrap(api.POST('/api/devices', {body}))

/** One edit to one device or several, made to every one or refused whole. */
export const editDevices = (body: Schemas['DevicesEdit']) => unwrap(api.PATCH('/api/devices', {body}))

/** Devices go by id, <name>@<group>: two groups may each have a device of one name. */
export const revokeDevices = (devices: string[]) => unwrap(api.POST('/api/devices/revoke', {body: {devices}}))

/** A revoke the draft holds, taken back: the device as live has it, with its id, so its links. */
export const keepDevice = (key: string) => unwrap(api.POST('/api/devices/{key}/keep', {params: {path: {key}}}))

/** A device's warnings set aside, for every operator, until they say anything else: a new day's traffic or a new address shows again. */
export function useDismissDevice() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: (key: string) => unwrap(api.POST('/api/devices/{key}/dismiss', {params: {path: {key}}})),
        onError: (error) => toast({title: errorText(error), tone: 'danger'}),
        onSettled: () => queryClient.invalidateQueries({queryKey: devicesQuery.queryKey}),
    })
}

export const renewDevice = (key: string) => unwrap(api.POST('/api/devices/{key}/renew', {params: {path: {key}}}))

/** Renamed in its group, keeping its id: its links and subscription URL stay. */
export const renameDevice = (key: string, name: string) =>
    unwrap(api.POST('/api/devices/{key}/rename', {params: {path: {key}}, body: {name}}))

/** A device's links: credentials, fetched on demand and kept in no cache. */
export const deviceLinks = (key: string) => unwrap(api.GET('/api/devices/{key}/links', {params: {path: {key}}}))

export const savePools = (pools: Pools) => unwrap(api.PUT('/api/pools', {body: pools}))
