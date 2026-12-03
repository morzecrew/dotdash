import {keepPreviousData, queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type History = Schemas['HistoryView']
export type Point = Schemas['HistoryPoint']

export const SPANS = {day: 86_400, week: 7 * 86_400} as const
export type Span = keyof typeof SPANS
/** Which of a step's latencies a latency chart draws. */
export type Stat = 'p50' | 'p90' | 'max'

/** A machine's history; with canary, its paths as that canary alone read them, as two canaries' latencies don't mix. */
export const historyQuery = (machine: string, span: Span, canary?: string) =>
    queryOptions({
        queryKey: ['history', machine, span, canary ?? null],
        queryFn: () => unwrap(api.GET('/api/history', {params: {query: {machine, span: SPANS[span], canary}}})),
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

/**
 * One chart from a history: each series `<family>/<id>` of families, as its share up in %; or with stat, each
 * `<family>/<id>/ms`, as that latency, split where `<family>/<id>` has a point and it none: everything read
 * then was down. Lines keep one slot whether a chart shows them up or by latency.
 */
export function chart(h: History, families: string[], stat: Stat | null = null): Chart {
    const times = Array.from({length: Math.ceil((h.end - h.start) / h.step)}, (_, i) => h.start + i * h.step)
    const ids = new Map<string, {family: number; id: string}>()
    for (const name of Object.keys(h.series)) {
        const [family = '', ...rest] = name.split('/')
        const f = families.indexOf(family)
        if (f < 0) continue
        const id = rest.at(-1) === 'ms' ? rest.slice(0, -1).join('/') : rest.join('/')
        ids.set(`${family}/${id}`, {family: f, id: family === 'cdn' ? `cdn:${id}` : id})
    }
    const order = [...ids.entries()].sort(
        ([, a], [, b]) => a.family - b.family || rank(a.id) - rank(b.id) || a.id.localeCompare(b.id),
    )
    const along = (points: Point[] | undefined, value: (p: Point) => number) => {
        const out: (number | null)[] = times.map(() => null)
        for (const p of points ?? []) {
            const i = Math.round((p.at - h.start) / h.step)
            if (i >= 0 && i < times.length) out[i] = value(p)
        }
        return out
    }
    // ponytail: past SLOTS lines the rest are left out; fold them into one if a machine ever has that many.
    const lines = order.slice(0, SLOTS).map(([series, {id}], slot) => {
        const up = along(h.series[series], (p) => Math.round(p.mean * 1000) / 10)
        const values = stat ? along(h.series[`${series}/ms`], (p) => Math.round(p[stat])) : up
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
export const SHARE_STEP: Record<Span, number> = {day: 3600, week: 6 * 3600}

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
