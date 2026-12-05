import type {Machine} from '@/features/machines/api'
import {agoText} from '@/features/machines/health'
import {cdnDomain} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'
import type {Tone} from '@/shared/ui/StatusText'

import type {Cdn, CdnState} from './api'

const t = en.cdns

/** Its name, else its first host's domain (as the rest of the UI names a host no CDN names), else "unnamed CDN". */
export const cdnLabel = (c: {name?: string | null; hosts: ({host: string} | string)[]}) => {
    const first = c.hosts[0]
    return c.name ?? (first ? cdnDomain(typeof first === 'string' ? first : first.host) : t.unnamed)
}

export const FAILING: CdnState[] = ['down', 'off', 'below']
export const failing = (c: Cdn) => FAILING.includes(c.state)

/** Its share through over the last day, in %, one decimal; null with nothing read. */
export const pct = (through?: number | null) => (through == null ? null : Math.round(through * 1000) / 10)

/** A state in words: its tone, its word, and what its tooltip says (why, or the line it fell under). */
export function stateOf(c: {state: CdnState; why?: string | null; through?: number | null; line?: number}): {
    tone: Tone | 'muted'
    word: string
    tip?: string
} {
    const s = t.states
    const share = pct(c.through) ?? 0
    switch (c.state) {
        case 'through':
            return {tone: 'ok', word: s.through(share)}
        case 'below':
            return {tone: 'bad', word: s.through(share), tip: s.belowTip(c.line ?? 0)}
        case 'off':
            return {tone: 'warn', word: s.off}
        case 'down':
            return {tone: 'bad', word: s.down, tip: c.why ?? undefined}
        case 'trial':
            return {tone: 'info', word: s.trial, tip: s.trialTip}
        case 'paused':
            return {tone: 'muted', word: s.paused}
        case 'planned':
            return {tone: 'muted', word: s.planned, tip: c.why ?? undefined}
        default:
            return {tone: 'muted', word: s.unchecked, tip: c.why ?? undefined}
    }
}

/** "3 CDNs · 1 failing · 1 planned": the count line's parts. */
export const countParts = (cdns: Cdn[]) => {
    const bad = cdns.filter(failing).length
    const planned = cdns.filter((c) => c.state === 'planned').length
    return [t.count(cdns.length), bad > 0 && t.failing(bad), planned > 0 && t.planned(planned)].filter(
        (p): p is string => !!p,
    )
}

/**
 * Its last reading in a line: each canary's newest, "2 of 2 canaries · 12 min ago" when every one got through, else
 * the first that failed, "stalled at c2"; null when none has read it.
 */
export function lastReading(seen: Cdn['seen'], now?: number): {text: string; bad: boolean} | null {
    if (!seen?.length) return null
    const canaries = [...new Set(seen.map((s) => s.canary))]
    const failed = seen.find((s) => !s.through)
    if (failed)
        return {
            text: t.reading.failed(en.machines.cdnWhy[failed.why ?? 'unreachable'] ?? '', failed.canary),
            bad: true,
        }
    const at = Math.max(0, ...seen.map((s) => s.at ?? 0))
    return {text: t.reading.all(canaries.length, canaries.length, at ? agoText(at, now) : ''), bad: false}
}

export type Origin = {name: string; kind: 'relay' | 'server'; why?: string}

/**
 * What a CDN of a kind may be in front of: a relay or server with its own site, a door a relay alone. A relay
 * without its own site (its facts carry no xhttp entry) or not read yet is listed with why it can't.
 */
export function origins(machines: Machine[], kind: 'site' | 'door'): Origin[] {
    return machines.flatMap((m): Origin[] => {
        if (m.relay)
            return [
                {
                    name: m.name,
                    kind: 'relay',
                    why: !m.relay.facts ? t.noFacts : m.relay.entries?.includes('xhttp') ? undefined : t.noSite,
                },
            ]
        if (m.server && kind === 'site') return [{name: m.name, kind: 'server'}]
        return []
    })
}

/** The Setup card's steps, each done or not, as the manager sees them: never ticked by hand. */
export function setupSteps(c: Cdn): {key: string; title: string; line?: string; done: boolean}[] {
    const s = t.page.steps
    const relay = c.of_kind === 'relay'
    const carried = c.hosts.length > 0 && c.hosts.every((h) => h.state !== 'planned' && h.state !== 'paused')
    const read = c.seen?.some((x) => x.through) || c.hosts.some((h) => h.state === 'through')
    return [
        {key: 'drafted', title: s.drafted, done: true},
        {key: 'published', title: s.published, line: s.publishedLine, done: c.live && !c.changed},
        {key: 'carried', title: s.carried(c.of), line: s.carriedLine(c.of, relay), done: carried},
        {key: 'read', title: s.read, line: s.readLine, done: !!read},
    ]
}

/** A host's XHTTP extra as typed: null when empty, the object when it is one, undefined when it is not. */
export function parseExtra(text: string): Record<string, unknown> | null | undefined {
    if (!text.trim()) return null
    try {
        const value: unknown = JSON.parse(text)
        return value && typeof value === 'object' && !Array.isArray(value)
            ? (value as Record<string, unknown>)
            : undefined
    } catch {
        return undefined
    }
}

const EDGE = /^[0-9A-Fa-f.:]+(\/(0|[1-9][0-9]{0,2}))?$/

/**
 * A door's edge addresses as typed, one per line (or commas): `any`, the addresses, or null with none (the relay keeps
 * its own); `bad`, the first that is no address or range (the service checks each in full).
 */
export function parseEdges(text: string): {edges: string[] | 'any' | null; bad?: string} {
    const words = text.split(/[\s,]+/).filter(Boolean)
    if (!words.length) return {edges: null}
    if (words.length === 1 && words[0]?.toLowerCase() === 'any') return {edges: 'any'}
    return {edges: words, bad: words.find((w) => !EDGE.test(w))}
}

/** Edge addresses as the field shows them: one per line, or `any`. */
export const edgesText = (edges?: string[] | 'any' | null) => (edges === 'any' ? 'any' : (edges ?? []).join('\n'))

/** A name as cdn_names takes one: letters, digits, space, `.`, `_` and `-`, 1 to 32, no space at either end. */
export const NAME = /^[A-Za-z0-9._-]([A-Za-z0-9._ -]{0,30}[A-Za-z0-9._-])?$/
