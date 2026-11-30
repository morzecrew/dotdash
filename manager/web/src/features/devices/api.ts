import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Device = Schemas['DeviceView']
export type Group = Schemas['GroupView']
export type Links = Schemas['Links']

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

export const addGroup = (name: string) => unwrap(api.POST('/api/groups', {body: {name}}))

export const removeGroup = (name: string) => unwrap(api.DELETE('/api/groups/{name}', {params: {path: {name}}}))

export const addDevice = (name: string, group: string | null, desktop: boolean) =>
    unwrap(api.POST('/api/devices', {body: {name, group, desktop}}))

export const editDevice = (name: string, body: {group?: string; desktop?: boolean}) =>
    unwrap(api.PATCH('/api/devices/{name}', {params: {path: {name}}, body}))

export const revokeDevice = (name: string) => unwrap(api.DELETE('/api/devices/{name}', {params: {path: {name}}}))

export const renewDevice = (name: string) => unwrap(api.POST('/api/devices/{name}/renew', {params: {path: {name}}}))

/** A device's links: credentials, fetched on demand and kept in no cache. */
export const deviceLinks = (name: string) => unwrap(api.GET('/api/devices/{name}/links', {params: {path: {name}}}))

export const savePools = (pools: Record<string, string[]>) => unwrap(api.PUT('/api/pools', {body: pools}))
