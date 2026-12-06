import {useQuery} from '@tanstack/react-query'

import {machinesQuery, type Machine} from '@/features/machines/api'
import type {Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

/** A CDN as a relay's or server's node lists it (app/views.py CdnRef): no id for a host its relay reports alone. */
export type CdnRef = Schemas['CdnRef']

/** A CDN's name until the operator gives it one: its registrable domain, q0.edge.example.net as example.net. */
export function cdnDomain(host: string): string {
    const labels = host.split('.')
    // ponytail: a few second-level suffixes by word (example.co.uk), not the public suffix list; name the rest.
    const keep = labels.length > 2 && /^(ac|co|com|edu|gov|net|org)$/.test(labels.at(-2) ?? '') ? 3 : 2
    return labels.slice(-keep).join('.')
}

/** Each CDN's name, by its host: the one the operator gave the CDN holding it, else its domain. */
export function cdnNamer(machines: Iterable<Machine>): (host: string) => string {
    const names: Record<string, string> = {}
    for (const m of machines)
        for (const c of m.relay?.cdns ?? m.server?.cdns ?? []) for (const h of c.hosts) if (c.name) names[h] = c.name
    return (host) => names[host] ?? cdnDomain(host)
}

export const useCdnName = () => cdnNamer(useQuery(machinesQuery).data ?? [])

/** A CDN as the hosts' index has it: its key (its id, or the one host its relay reports alone), name and machine. */
export type CdnEntry = {
    key: string
    id: string | null
    name: string
    named: boolean
    kind: CdnRef['kind']
    of: string
    hosts: string[]
}

/** Each host's CDN, as the machines' nodes list them: its name, else its first host's domain. */
export function cdnIndex(machines: Iterable<Machine>): Map<string, CdnEntry> {
    const out = new Map<string, CdnEntry>()
    for (const m of machines)
        for (const c of m.relay?.cdns ?? m.server?.cdns ?? []) {
            const first = c.hosts[0] ?? ''
            const entry = {
                key: c.id ?? first,
                id: c.id ?? null,
                name: c.name ?? cdnDomain(first),
                named: !!c.name,
                kind: c.kind,
                of: m.name,
                hosts: c.hosts,
            }
            for (const h of c.hosts) out.set(h, entry)
        }
    return out
}

export const useCdnIndex = () => cdnIndex(useQuery(machinesQuery).data ?? [])

/** The name the operator gave the CDN of the first host a line's word or item carries, for a muted note after it. */
export function namedIn(text: string, index: Map<string, CdnEntry>): string | null {
    for (const [host, c] of index) if (c.named && text.includes(host)) return c.name
    return null
}

/** A path as a label says it: cdn:<host> by its CDN's name ("CDN · edge"), the rest as they are. */
export const pathLabel = (path: string, cdn: (host: string) => string) =>
    path.startsWith('cdn:') ? en.machines.history.cdnTitle(cdn(path.slice(4))) : path

/** One tag of a relay's entries: what it reads, and the CDN's host behind a name. */
export type EntryTag = {label: string; host?: string}

/**
 * A relay's or server's entries as tags: its transports as they are, then one tag per CDN host (app/views.py
 * CdnRef), cdn or origin (a door) by its name, its host kept for the tooltip. A paused CDN's hosts are left out.
 */
export function entryTags(entries: string[], cdns: CdnRef[], cdn: (host: string) => string): EntryTag[] {
    return [
        ...entries.map((label) => ({label})),
        ...cdns
            .filter((c) => !c.paused)
            .flatMap((c) =>
                c.hosts.map((host) => ({label: `${c.kind === 'door' ? 'origin' : 'cdn'} · ${cdn(host)}`, host})),
            ),
    ]
}
