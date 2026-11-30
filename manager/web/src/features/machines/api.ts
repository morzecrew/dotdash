import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Machine = Schemas['MachineView']
export type Reading = Schemas['Reading']

/** The observe loop reads every 10 minutes; a minute's polling shows a round soon after it lands. */
const POLL = 60_000

export const machinesQuery = queryOptions({
    queryKey: ['machines'],
    queryFn: () => unwrap(api.GET('/api/machines')),
    refetchInterval: POLL,
})

export const machineQuery = (name: string) =>
    queryOptions({
        queryKey: ['machines', name],
        queryFn: () => unwrap(api.GET('/api/machines/{name}', {params: {path: {name}}})),
        refetchInterval: POLL,
    })

export type Settings = Schemas['MachineView']['settings']
export type TicketRequest = Schemas['TicketRequest']
export type Ticket = Schemas['TicketView']

export const addMachine = (name: string, settings: Settings, credentials?: string) =>
    unwrap(api.POST('/api/machines', {body: {name, settings, credentials}}))

/** Its settings whole, and its own credential: unset keeps it, "" drops it. */
export const editMachine = (name: string, body: {settings?: Settings; credentials?: string}) =>
    unwrap(api.PATCH('/api/machines/{name}', {params: {path: {name}}, body}))

export const removeMachine = (name: string) => unwrap(api.DELETE('/api/machines/{name}', {params: {path: {name}}}))

/** A ticket's one-liner: needs a recent sign-in, as its script carries a credential. */
export const makeTicket = (name: string, body: TicketRequest) =>
    unwrap(api.POST('/api/machines/{name}/tickets', {params: {path: {name}}, body}))
