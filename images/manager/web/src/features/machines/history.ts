import {keepPreviousData, queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type History = Schemas['HistoryView']
export type Point = Schemas['HistoryPoint']

export const SPANS = {day: 86_400, week: 7 * 86_400, month: 30 * 86_400} as const
export type Span = keyof typeof SPANS
/** Which of a step's latencies a latency chart draws. */
export type Stat = 'p50' | 'p90' | 'max'

/**
 * A machine's history over the span and the one before it, which its cards' changes are against; with canary, its
 * paths as that canary alone read them, as two canaries' latencies don't mix.
 */
export const historyQuery = (machine: string, span: Span, canary?: string) =>
    queryOptions({
        queryKey: ['history', machine, span, canary ?? null],
        queryFn: () => unwrap(api.GET('/api/history', {params: {query: {machine, span: 2 * SPANS[span], canary}}})),
        // The chart keeps its frame while another span loads.
        placeholderData: keepPreviousData,
        refetchInterval: 60_000,
    })

/** Points this far apart, or nearer, are joined (and neighbouring steps always): canaries read about hourly. */
export const GAP = 2 * 3600
/** The palette's slots: a chart draws this many lines at most. */
export const SLOTS = 8
/** Paths in the order devices try them, so each keeps its colour whatever a span shows. */
const ORDER = ['reality', 'xhttp', 'xhttp-reality', 'mkcp', 'hysteria2']

export interface Line {
    /** A path, cdn:<name>, an upstream's tag, or a leg's <group>/<host>. */
    id: string
    /** Its palette slot, by its place among every line of its families. */
    slot: number
    /** One per step: null where nothing was read. */
    values: (number | null)[]
    /** The [step, value] runs drawn joined: split where points are more than GAP apart, or where it read down. */
    runs: [number, number][][]
}

export interface Chart {
    /** Each step's start, in Unix seconds: start, then every step seconds. */
    times: number[]
    start: number
    step: number
    lines: Line[]
}

const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length)
/** Paths in the order devices try them, then by name. */
export const byPath = (a: string, b: string) => rank(a) - rank(b) || a.localeCompare(b)

const steps = (h: History) => Math.ceil((h.end - h.start) / h.step)

/** One value per step of h from points: null where none fell. */
export function along(h: History, points: Point[] | undefined, value: (p: Point) => number) {
    const out: (number | null)[] = Array.from({length: steps(h)}, () => null)
    for (const p of points ?? []) {
        const i = Math.round((p.at - h.start) / h.step)
        if (i >= 0 && i < out.length) out[i] = value(p)
    }
    return out
}

/**
 * One chart from a history: each series `<family>/<id>` of families, as its share up in %; or with stat, each
 * `<family>/<id>/ms`, as that latency, split where `<family>/<id>` has a point and it none: everything read
 * then was down. Lines keep one slot whether a chart shows them up or by latency.
 */
export function chart(
    h: History,
    families: string[],
    stat: Stat | null = null,
    value: (p: Point) => number = (p) => Math.round(p.mean * 1000) / 10,
): Chart {
    const times = Array.from({length: steps(h)}, (_, i) => h.start + i * h.step)
    const ids = new Map<string, {family: number; id: string}>()
    for (const name of Object.keys(h.series)) {
        const [family = '', ...rest] = name.split('/')
        const f = families.indexOf(family)
        if (f < 0) continue
        const id = rest.at(-1) === 'ms' ? rest.slice(0, -1).join('/') : rest.join('/')
        ids.set(id ? `${family}/${id}` : family, {family: f, id: family === 'cdn' ? `cdn:${id}` : id || family})
    }
    const order = [...ids.entries()].sort(
        ([, a], [, b]) => a.family - b.family || rank(a.id) - rank(b.id) || a.id.localeCompare(b.id),
    )
    // ponytail: past SLOTS lines the rest are left out; fold them into one if a machine ever has that many.
    const lines = order.slice(0, SLOTS).map(([series, {id}], slot) => {
        const up = along(h, h.series[series], value)
        const values = stat ? along(h, h.series[`${series}/ms`], (p) => Math.round(p[stat])) : up
        const runs: [number, number][][] = []
        let run: [number, number][] = []
        values.forEach((v, i) => {
            const down = stat !== null && v === null && up[i] !== null
            const prev = run.at(-1)
            const far = prev !== undefined && (i - prev[0]) * h.step > Math.max(GAP, h.step)
            if ((down || far) && run.length) {
                runs.push(run)
                run = []
            }
            if (v !== null) run.push([i, v])
        })
        if (run.length) runs.push(run)
        return {id, slot, values, runs}
    })
    return {times, start: h.start, step: h.step, lines: lines.filter((l) => l.runs.length > 0)}
}

/** A share-up chart's step for each span: an hourly reading, 0 or 1, alone in its step reads as noise. */
export const SHARE_STEP: Record<Span, number> = {day: 3600, week: 6 * 3600, month: 24 * 3600}

/** How many readings a series holds over a history. */
export const readingsIn = (h: History, name: string) => (h.series[name] ?? []).reduce((n, p) => n + p.n, 0)

/** A step's total, for a series kept as a mean per round: traffic moved, its rounds' bytes summed. */
export const total = (p: Point) => p.mean * p.n

/** A history in steps of every seconds at least: each step's points merged, their mean weighted by count. */
export function coarser(h: History, every: number): History {
    if (every <= h.step) return h
    const merged = (points: Point[]) => {
        const by = new Map<number, Point>()
        for (const p of points) {
            const at = p.at - (p.at % every)
            const q = by.get(at)
            const n = (q?.n ?? 0) + p.n
            const mix = (k: 'mean' | 'p50' | 'p90') => ((q ? q[k] * q.n : 0) + p[k] * p.n) / n
            by.set(at, {at, n, mean: mix('mean'), p50: mix('p50'), p90: mix('p90'), max: Math.max(q?.max ?? 0, p.max)})
        }
        return [...by.values()]
    }
    return {
        start: h.start - (h.start % every),
        end: h.end,
        step: every,
        series: Object.fromEntries(Object.entries(h.series).map(([name, points]) => [name, merged(points)])),
    }
}

/** The step nearest i with anything read; or with by, the next one that way; null where there is none. */
export function nearest(c: Chart, i: number, by: -1 | 0 | 1 = 0): number | null {
    const read = (j: number) => j >= 0 && j < c.times.length && c.lines.some((l) => (l.values[j] ?? null) !== null)
    for (let d = by ? 1 : 0; d < c.times.length; d++) {
        const found = (by ? [i + by * d] : [i - d, i + d]).find(read)
        if (found !== undefined) return found
    }
    return null
}

/** A latency axis's top: the least of 1, 2, 2.5 or 5 times a power of ten at or above the highest value. */
export function niceMax(values: number[]): number {
    const top = Math.max(1, ...values)
    const power = 10 ** Math.floor(Math.log10(top))
    return [1, 2, 2.5, 5, 10].map((m) => m * power).find((m) => m >= top) ?? top
}

/** A two-span history split where this span starts: the span before, and this one. */
export function halves(h: History, span: Span): {previous: History; current: History} {
    const mid = h.end - SPANS[span]
    const at = mid - (mid % h.step)
    const part = (start: number, end: number): History => ({
        start,
        end,
        step: h.step,
        series: Object.fromEntries(
            Object.entries(h.series)
                .map(([name, points]) => [name, points.filter((p) => p.at >= start && p.at < end)] as const)
                .filter(([, points]) => points.length),
        ),
    })
    return {previous: part(h.start, at), current: part(at, h.end)}
}

/** A canary's own history, one target's alone: `path/<target>/<path>` as `path/<path>`, and its CDNs the same. */
export function pick(h: History, target: string): History {
    const series: History['series'] = {}
    for (const [name, points] of Object.entries(h.series)) {
        const [family = '', of, ...rest] = name.split('/')
        if (of === target && (family === 'path' || family === 'cdn')) series[[family, ...rest].join('/')] = points
    }
    return {...h, series}
}

/** The targets a canary's own history has readings of, by name. */
export const targets = (h: History) =>
    [...new Set(Object.keys(h.series).flatMap((name) => (name.startsWith('path/') ? [name.split('/')[1] ?? ''] : [])))]
        .filter(Boolean)
        .sort()

/** What was read up, in %, weighted by count; null with nothing read. */
export function shareOf(points: Point[]): number | null {
    const n = points.reduce((sum, p) => sum + p.n, 0)
    return n ? Math.round((points.reduce((sum, p) => sum + p.mean * p.n, 0) / n) * 1000) / 10 : null
}

export const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)
export const change = (now: number | null, before: number | null) =>
    now === null || before === null ? null : Math.round((now - before) * 10) / 10

export interface Card {
    /** A path, an upstream's tag, a leg's <group>/<host>; on a canary's page, a target. */
    id: string
    /** Its share up over the span, in %; null with nothing read. */
    share: number | null
    /** Its latest value: a latency, or a target's share through. */
    latest: number | null
    /** The span's mean less the span before's, in the same unit. */
    delta: number | null
    /** One value per step of the trend's history, oldest first. */
    trend: (number | null)[]
}

/**
 * A card for each `<family>/<id>` of this span: its share up, its latency by stat (the latest, and the span's mean
 * against the span before's), and that latency at trend's steps.
 */
export function cards(current: History, previous: History, family: string, stat: Stat, trend: History): Card[] {
    const ids = new Set<string>()
    for (const name of Object.keys(current.series))
        if (name.startsWith(`${family}/`) && !name.endsWith('/ms')) ids.add(name.slice(family.length + 1))
    return [...ids].sort(byPath).map((id) => {
        const name = `${family}/${id}`
        const ms = (h: History) => (h.series[`${name}/ms`] ?? []).map((p) => p[stat])
        const now = ms(current)
        return {
            id,
            share: shareOf(current.series[name] ?? []),
            latest: now.length ? Math.round(now.at(-1) ?? 0) : null,
            delta: change(mean(now), mean(ms(previous))),
            trend: along(trend, trend.series[`${name}/ms`], (p) => Math.round(p[stat])),
        }
    })
}

/** On a canary's page, a card per target: the share of its paths through, latest at trend's steps, and its trend. */
export function targetCards(current: History, previous: History, trend: History): Card[] {
    const through = (h: History, target: string) =>
        Object.entries(pick(h, target).series).flatMap(([name, points]) =>
            name.startsWith('path/') && !name.endsWith('/ms') ? points : [],
        )
    return targets(current).map((target) => {
        const byStep = new Map<number, Point[]>()
        for (const p of through(trend, target)) byStep.set(p.at, [...(byStep.get(p.at) ?? []), p])
        const values: (number | null)[] = Array.from({length: steps(trend)}, () => null)
        for (const [at, points] of byStep) {
            const i = Math.round((at - trend.start) / trend.step)
            if (i >= 0 && i < values.length) values[i] = shareOf(points)
        }
        const share = shareOf(through(current, target))
        return {
            id: target,
            share,
            latest: values.findLast((v) => v !== null) ?? null,
            delta: change(share, shareOf(through(previous, target))),
            trend: values,
        }
    })
}

/** One share through per step of h, in %, its series (a CDN's hosts) as one, each step weighted by its readings. */
export function throughSteps(h: History, names = Object.keys(h.series)): (number | null)[] {
    const out: (number | null)[] = Array.from({length: Math.ceil((h.end - h.start) / h.step)}, () => null)
    const byStep = new Map<number, Point[]>()
    for (const name of names) for (const p of h.series[name] ?? []) byStep.set(p.at, [...(byStep.get(p.at) ?? []), p])
    for (const [at, points] of byStep) {
        const i = Math.round((at - h.start) / h.step)
        if (i >= 0 && i < out.length) out[i] = shareOf(points)
    }
    return out
}
