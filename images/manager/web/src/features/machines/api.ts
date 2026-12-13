import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

export type Machine = Schemas['MachineView']
export type Reading = Schemas['Reading']

/** A machine's kind as a tag says it: a utility's is the bundle it runs, Acme. */
export const kindLabel = (m: Pick<Machine, 'kind' | 'product'>) =>
    m.product ? (en.forms.products[m.product] ?? m.product) : (en.forms.kinds[m.kind] ?? m.kind)

/** A machine as the UI names it: a cover app, which nothing lists, as its product on its host. */
export const shownName = (m: Pick<Machine, 'kind' | 'name' | 'product' | 'host'>) =>
    m.kind === 'app' ? en.machine.appOn(kindLabel(m), m.host ?? '') : m.name

/** The cover apps the manager follows on a server or relay, shown inside it alone. */
export const appsOf = (all: Machine[], host: string) => all.filter((m) => m.kind === 'app' && m.host === host)

/** dotdash-utils' cover apps, in the order the UI lists them: each its own channel, all on one release. */
export const COVER_APPS: NonNullable<Schemas['TicketRequest']['product']>[] = [
    'vaultwarden',
    'uptime-kuma',
    'beszel',
    'gotify',
    'registry',
    'cyberchef',
    'memos',
    'dufs',
]

/** A machine's channel, as the network's channels key it: its kind's, a cover app's product's. */
export const channelOf = (m: Pick<Machine, 'kind' | 'product'>) => (m.kind === 'app' ? (m.product ?? m.kind) : m.kind)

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
/** Its settings into the draft; a canary's own slow lines (slow), the manager's own, at once. */
export const editMachine = (
    name: string,
    body: {settings?: Settings; credentials?: string; slow?: Record<string, number>},
) => unwrap(api.PATCH('/api/machines/{name}', {params: {path: {name}}, body}))

export const removeMachine = (name: string) => unwrap(api.DELETE('/api/machines/{name}', {params: {path: {name}}}))

/** Renamed in the manager at once; links, a relay's: its name on its devices too, at Publish. Its undo renames it back. */
export const renameMachine = (name: string, body: Schemas['MachineRename']) =>
    unwrap(api.POST('/api/machines/{name}/rename', {params: {path: {name}}, body}))

/** A ticket's one-liner: needs a recent sign-in, as its script carries a credential. */
export const makeTicket = (name: string, body: TicketRequest) =>
    unwrap(api.POST('/api/machines/{name}/tickets', {params: {path: {name}}, body}))

export type TicketState = Schemas['TicketState']

/** Where a ticket is: the dialog polls it until its output is in, it expires, or it is cancelled. */
export const ticketQuery = (ref: string) =>
    queryOptions({
        queryKey: ['tickets', ref],
        queryFn: () => unwrap(api.GET('/api/tickets/{ref}', {params: {path: {ref}}})),
    })

/** A ticket spent unused: its script can no longer be fetched, nor its output posted. */
export const cancelTicket = (ref: string) => unwrap(api.DELETE('/api/tickets/{ref}', {params: {path: {ref}}}))

/** The one-liner for a ticket's URL, through how the operator's terminal reaches the machine as root. */
export const ticketCommand = (url: string, via: string) =>
    `curl -fsS ${url}/script | ${via.trim()} | curl -sS --fail-with-body --data-binary @- ${url}`
