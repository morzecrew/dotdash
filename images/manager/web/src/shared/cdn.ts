import {useQuery} from '@tanstack/react-query'

import {machinesQuery, type Machine} from '@/features/machines/api'
import {en} from '@/shared/i18n/en'

/** A CDN's name until the operator gives it one: its registrable domain, q0.edge.example.net as example.net. */
export function cdnDomain(host: string): string {
    const labels = host.split('.')
    // ponytail: a few second-level suffixes by word (example.co.uk), not the public suffix list; name the rest.
    const keep = labels.length > 2 && /^(ac|co|com|edu|gov|net|org)$/.test(labels.at(-2) ?? '') ? 3 : 2
    return labels.slice(-keep).join('.')
}

/** Each CDN's name, by its host: the one its relay's settings give it, else its domain. UI-only: no machine gets it. */
export function cdnNamer(machines: Iterable<Machine>): (host: string) => string {
    const names: Record<string, string> = {}
    for (const m of machines) if (m.settings?.kind === 'relay') Object.assign(names, m.settings.cdn_names)
    return (host) => names[host] ?? cdnDomain(host)
}

export const useCdnName = () => cdnNamer(useQuery(machinesQuery).data ?? [])

/** A path as a label says it: cdn:<host> by its CDN's name ("CDN · edge"), the rest as they are. */
export const pathLabel = (path: string, cdn: (host: string) => string) =>
    path.startsWith('cdn:') ? en.machines.history.cdnTitle(cdn(path.slice(4))) : path

/** One tag of a relay's entries: what it reads, and the CDN's host behind a name. */
export type EntryTag = {label: string; host?: string}

/**
 * A relay's entries as tags. The service writes its fronts as "cdn <host>,<host>" and "origin <host>,<host>"
 * (app/views.py): those become one tag per CDN, by its name, its host kept for the tooltip. The rest stay as they are.
 */
export function entryTags(entries: string[], cdn: (host: string) => string): EntryTag[] {
    return entries.flatMap((entry) => {
        const [kind, hosts] = entry.split(' ', 2)
        if ((kind !== 'cdn' && kind !== 'origin') || !hosts) return [{label: entry}]
        return hosts.split(',').map((host) => ({label: `${kind} · ${cdn(host)}`, host}))
    })
}
