import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

import type {Reading} from './api'

const L = en.machines.latency

export type Split = Schemas['LatencyView']
/** The canary, its target (`<machine>@<group>`) and the path the modal opens on. */
export type At = {canary: string; target: string; path: string}

export const latencyQuery = ({canary, target, path}: At) =>
    queryOptions({
        queryKey: ['latency', canary, target, path],
        // The client reads the tuple line_range as a list: the same body, cast to the schema's own type.
        queryFn: async () =>
            (await unwrap(
                api.GET('/api/machines/{name}/latency', {params: {path: {name: canary}, query: {target, path}}}),
            )) as Split,
    })

/** The path a canary's row opens on: its slowest round trip; none without one. */
export const slowest = (r: Reading) =>
    Object.entries(r.latency_ms ?? {})
        .filter(([p]) => r.paths?.[p])
        .sort((a, b) => b[1] - a[1])[0]?.[0]

/** The bars' scale: past the largest figure, in whole 50s, and a tick every 100 ms (250, 500 on a long one). */
export function axis(max: number) {
    const domain = Math.max(100, Math.ceil((max * 1.05) / 50) * 50)
    const step = domain <= 600 ? 100 : domain <= 1500 ? 250 : 500
    const ticks: number[] = []
    for (let v = 0; v <= domain; v += step) ticks.push(v)
    return {domain, ticks}
}

export type Seg = {kind: 'hop' | 'leg' | 'up' | 'rest'; ms: number; about: boolean}

/** The round trip's parts as the bar draws them, with the rest where every part was measured and they fall short. */
export function segments(v: Split): Seg[] {
    const parts: Seg[] = []
    if (v.hop) parts.push({kind: 'hop', ms: v.hop.ms, about: v.hop.how === 'derived'})
    if (v.leg) parts.push({kind: 'leg', ms: v.leg.ms, about: v.leg.how === 'derived'})
    if (v.upstream) parts.push({kind: 'up', ms: v.upstream.ms, about: false})
    const rest = v.latency - parts.reduce((n, s) => n + s.ms, 0)
    return rest >= 1 ? [...parts, {kind: 'rest', ms: rest, about: true}] : parts
}

/** What its parts, as they are, add up to. */
export const partsSum = (v: Split) => (v.hop?.ms ?? 0) + (v.leg?.ms ?? 0) + (v.upstream?.ms ?? 0)

/** Who the hop reaches: the relay, or past a relay with no leg reported the server, or the server itself. */
export const entryOf = (v: Split) => (v.relay && v.leg ? v.relay : (v.server ?? v.target))

export type Line = {tone?: 'warn' | 'clock'; head: string; more?: string}

/**
 * What stands out, at most two lines, first match first: past the slow line, leading with the part most of it;
 * what keeps it from being split, and what would fix it; setup at 3+ round trips; the part most of it.
 */
export function standsOut(v: Split, slow: number, since: string | null = null): Line[] {
    const o = L.out
    const why = v.why ?? []
    const stands = v.stands ?? []
    const main = stands.find((s) => s !== 'setup')
    const rel = (r?: string | null) => r ?? L.before
    const server = v.server ?? v.target
    const to = entryOf(v)
    const head = {
        upstream: [o.slowUpstream, o.upstream(v.upstream?.ms ?? 0, v.latency), o.upstreamMore(v.line ?? null)],
        entry: [
            o.slowEntry(to),
            o.entry(to, v.hop?.how === 'derived' ? L.aboutNumber(v.hop.ms) : String(v.hop?.ms ?? 0), v.latency),
            v.relay ? o.entryRelay(v.canary) : o.entryServer(v.canary, to),
        ],
        leg: [o.slowLeg, o.leg(v.leg?.ms ?? 0, v.latency), o.legMore(v.relay ?? '', server)],
    } as const
    const lines: Line[] = []
    if (v.latency > slow)
        lines.push({
            tone: 'warn',
            head: o.slow(main ? head[main][0] : why.length ? o.slowPast : o.slowNone),
            more: main && head[main][2],
        })
    for (const w of why)
        lines.push(
            w === 'no_server'
                ? {head: o.noServer(v.group), more: o.noServerMore(v.relay ?? v.target)}
                : w === 'server_old'
                  ? {head: o.serverOld(server, rel(v.server_release)), more: o.serverOldMore(server)}
                  : w === 'no_line'
                    ? {head: o.noLine(server)}
                    : w === 'line_down'
                      ? {head: o.lineDown(v.line ?? '', since), more: o.lineDownMore}
                      : w === 'apart'
                        ? {head: o.apart(partsSum(v), v.latency), more: o.apartMore}
                        : {tone: 'clock', head: o.canaryOld(v.canary, rel(v.canary_release)), more: o.canaryOldMore},
        )
    if (stands.includes('setup')) lines.push({head: v.relay ? o.setupRelay : o.setupServer(server)})
    if (main && v.latency <= slow) lines.push({head: head[main][1], more: head[main][2]})
    return lines.slice(0, 2)
}
