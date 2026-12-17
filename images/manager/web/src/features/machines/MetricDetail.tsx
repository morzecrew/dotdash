import {cn} from '@morze/ui'
import {useQuery} from '@tanstack/react-query'
import {Clock} from 'lucide-react'
import {useId, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode} from 'react'

import {cdnHistoryQuery, type Cdn} from '@/features/cdns/api'
import {cdnLabel} from '@/features/cdns/model'
import {useCdnName} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'
import {useCdnThrough, useSlow} from '@/shared/slow'
import {Button} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'
import {EmptyState} from '@/shared/ui/EmptyState'
import {formatDelta} from '@/shared/ui/MetricCard'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'

import {machinesQuery, type Machine} from './api'
import {
    chart,
    change,
    coarser,
    halves,
    historyQuery,
    mean,
    nearest,
    niceMax,
    pick,
    SHARE_STEP,
    shareOf,
    total,
    type Chart,
    type History,
    type Line,
    type Point,
    type Span,
    type Stat,
} from './history'
import {Control, legTitle, renameIn, Toolbar} from './History'

const t = en.machines.history
const d = en.machines.detail

/** What a card shows, and its dialog: a family of series; `cdn`, a CDN's own hosts on its page; cpu and mem, its host's. */
export type Family =
    'path' | 'upstream' | 'leg' | 'target' | 'devices' | 'connected' | 'traffic' | 'cdn' | 'cpu' | 'mem'
type Show = 'ms' | 'up'

/** Categorical slots that never read as status: blue, violet, pink, light grey, then lighter of each. */
const PALETTE = ['#4c8fe8', '#9a8cf0', '#d9608c', '#c4c4cc', '#8db8f2', '#c3b9f7', '#eba3bd', '#8e8e98']
/** Past this many series, the rest start hidden. */
const ON = 4
/** A stretch of nothing read this long, between readings, is drawn as a gap. */
const GAP_BAND = 4 * 3600
/** Under this many known points a series is collecting. */
const TREND_FROM = 3

const colour = (slot: number) => PALETTE[slot % PALETTE.length]
/** A family charted as a count, never as a share through or a latency: its host's CPU and memory, in %, among them. */
const counted = (family: Family): family is 'devices' | 'connected' | 'traffic' | 'cpu' | 'mem' =>
    family === 'devices' || family === 'connected' || family === 'traffic' || family === 'cpu' || family === 'mem'
const loadName = (id: string) => d.load[id] ?? id

/** A byte count in its unit: [12.4, 'GB', 1e9]. */
export function bytes(n: number): [number, string, number] {
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    const i = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log10(Math.max(1, n)) / 3)))
    const scale = 1000 ** i
    return [Math.round((n / scale) * 10) / 10, units[i] ?? 'B', scale]
}

/** "Thu 3 Dec, 17:00", local. */
export const stamp = (at: number) =>
    new Date(at * 1000).toLocaleString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
    })

/** The x axis's labels: every 3 hours over a day, each midnight over a week, every fifth midnight over a month. */
function ticks(start: number, end: number, span: Span): {at: number; label: string}[] {
    const out = []
    const d0 = new Date(start * 1000)
    d0.setMinutes(0, 0, 0)
    let days = 0
    for (; d0.getTime() <= end * 1000; d0.setHours(d0.getHours() + 1)) {
        const at = d0.getTime() / 1000
        if (at < start) continue
        if (span === 'day') {
            if (d0.getHours() % 3 === 0)
                out.push({at, label: d0.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})})
        } else if (d0.getHours() === 0) {
            if (span === 'week' || days % 5 === 0)
                out.push({at, label: d0.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric'})})
            days++
        }
    }
    return out
}

/** A series' name in the history, from its family and its line's id. */
function seriesOf(family: Family, id: string) {
    if (id.startsWith('cdn:')) return `cdn/${id.slice(4)}`
    if (family === 'connected' || family === 'traffic' || family === 'mem' || (family === 'cpu' && id === 'cpu'))
        return family
    return `${family === 'target' ? 'path' : family}/${id}`
}

/** The quantile q of values, by rank. */
function quantile(values: number[], q: number) {
    const s = [...values].sort((a, b) => a - b)
    return s.length ? (s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? null) : null
}

type Format = (v: number | null) => ReactNode

export const fig = (v: number | null, unit?: string): ReactNode =>
    v == null ? (
        en.common.none
    ) : (
        <>
            {Math.round(v * 10) / 10}
            {unit && <span className='k-unit'>{unit}</span>}
        </>
    )

/** Whose history a dialog charts: a machine's; or a CDN's hosts, with the canaries that read them. */
type Of =
    {machine: Machine; cdn?: undefined; watchers?: undefined} | {cdn: Cdn; watchers: string[]; machine?: undefined}

/**
 * What a MetricCard opens: its family's chart, large. Range, what it shows (latency or share through) and the stat;
 * series toggles by name (shift-click shows one alone); a crosshair with every series shown at that step, moved by
 * pointer or arrow keys; and each series' figures under it. One series shown, the area under it fades; several,
 * lines alone. A CDN's: its hosts by name, every canary's readings or one's, its line dashed.
 */
export function MetricDetailDialog({
    family,
    id,
    span: initialSpan,
    stat: initialStat,
    canary: initialCanary,
    onClose,
    ...of
}: Of & {
    family: Family
    id: string
    span: Span
    stat: Stat
    canary?: string
    onClose: () => void
}) {
    const [span, setSpan] = useState(initialSpan)
    const [stat, setStat] = useState(initialStat)
    const [canary, setCanary] = useState(initialCanary)
    const latencyFamily = family === 'path' || family === 'upstream' || family === 'leg' || family === 'target'
    const [show, setShow] = useState<Show>(latencyFamily && !id.startsWith('cdn:') ? 'ms' : 'up')
    const [picked, setPicked] = useState<Set<string> | null>(null)
    const {cdn} = of
    const own = of.machine?.kind === 'canary'
    const subject = of.machine ? of.machine.name : cdnLabel(of.cdn)
    const watchers = of.machine ? (own ? [] : (of.machine.watched_by ?? [])) : of.watchers
    const slowOf = useSlow()
    const cdnThrough = useCdnThrough()
    // The latency's slow line, as its card's: a path's is its canary's own for this machine, a target's this canary's
    // own for it; an upstream's or a leg's, the default.
    const slow = family === 'path' ? slowOf(canary, subject) : family === 'target' ? slowOf(subject, id) : slowOf()
    const q = useQuery(cdn ? cdnHistoryQuery(cdn.id, span, canary || undefined) : historyQuery(subject, span, canary))
    const parts = q.data && halves(q.data, span)
    const view = parts && build(parts.current, parts.previous, family, id, show, stat, span)
    const lines = view?.chart.lines ?? []
    // The card's own series first among those on; past ON, the rest start hidden.
    const on = picked ?? new Set(lines.filter((l, i) => i < ON || l.id === id).map((l) => l.id))
    const visible = lines.filter((l) => on.has(l.id))
    const toggle = (line: string, e: MouseEvent) => {
        if (e.shiftKey) return setPicked(new Set([line]))
        const next = new Set(on)
        if (next.has(line)) next.delete(line)
        else next.add(line)
        setPicked(next)
    }
    const counts = counted(family)
    const title =
        family === 'cdn'
            ? en.cdns.page.historyTitle
            : family === 'target'
              ? id.replace('@', ' · ')
              : counts
                ? d.titles[family]
                : t.charts[show][family === 'path' || family === 'upstream' || family === 'leg' ? family : 'path']
    // Device counts and traffic, upstreams and legs are the machine's own: no canary reads them, so none to pick.
    const mine = counts || family === 'upstream' || family === 'leg'
    const by = canary && !own && !mine ? d.asReadBy(subject, canary) : subject
    const lineName = useLineName(!!cdn)
    const all = useQuery(machinesQuery).data ?? []
    // A leg by its group, as its card says it: its host is on the machine's page.
    const name = (x: string) =>
        family === 'leg'
            ? legTitle(
                  x,
                  all,
                  lines.map((l) => l.id),
              ).title
            : family === 'cpu' || family === 'mem'
              ? loadName(x)
              : lineName(x)
    const opened = name(id)
    // Under any other chart of a machine's, its CPU busy on the same steps, where it has readings in range.
    const load = of.machine && family !== 'cpu' && parts && view ? coarser(parts.current, view.source.step) : null
    const strip = load && chart(load, ['cpu'], null, (p) => Math.round(p.mean * 10) / 10)
    const busy = strip?.lines.filter((l) => l.id === 'cpu') ?? []
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            size='lg'
            className='md-dialog'
            title={title}
            description={counts || family === 'target' ? by : `${by} · ${d.openedFrom(opened)}`}
            note={
                <span className='md-keys'>
                    <span className='k-kbd'>←</span>
                    <span className='k-kbd'>→</span> {d.keys.step}
                    <span className='k-sep'>·</span>
                    <span className='k-kbd'>Home</span>
                    <span className='k-kbd'>End</span> {d.keys.ends}
                    <span className='k-sep'>·</span>
                    <span className='k-kbd'>Esc</span> {d.keys.close}
                </span>
            }
            footer={
                <Button
                    variant='ghost'
                    onClick={onClose}
                >
                    {en.kit.close}
                </Button>
            }
        >
            <div className='md-tools'>
                <Toolbar
                    span={span}
                    onSpan={setSpan}
                    stat={latencyFamily ? stat : undefined}
                    statOff={show !== 'ms'}
                    onStat={setStat}
                    canary={canary}
                    all={cdn && en.cdns.page.allCanaries}
                    watchers={mine ? [] : watchers}
                    onCanary={setCanary}
                >
                    {latencyFamily && (
                        <Control label={d.show}>
                            <SegmentedControl
                                aria-label={d.show}
                                value={show}
                                onChange={setShow}
                                options={[
                                    {value: 'ms', label: d.shows.ms},
                                    {value: 'up', label: d.shows.up},
                                ]}
                            />
                        </Control>
                    )}
                </Toolbar>
            </div>
            {lines.length > 1 && (
                <div
                    className='md-series'
                    role='group'
                    aria-label={d.series}
                >
                    {lines.map((l) => (
                        <button
                            key={l.id}
                            type='button'
                            className={cn('k-chip', on.has(l.id) && 'is-active')}
                            aria-pressed={on.has(l.id)}
                            onClick={(e) => toggle(l.id, e)}
                        >
                            <span
                                className='md-sw'
                                style={{background: colour(l.slot)}}
                            />
                            {name(l.id)}
                        </button>
                    ))}
                    <span className='k-t-meta ml-2'>{d.toggles}</span>
                </div>
            )}
            {!view ? (
                <div className='md-chart'>
                    <div />
                    <div className='md-plot' />
                </div>
            ) : !visible.some((l) => l.values.filter((v) => v != null).length >= TREND_FROM) ? (
                <EmptyState
                    icon={Clock}
                    title={
                        lines.length
                            ? en.kit.collecting(
                                  Math.max(0, ...visible.map((l) => l.values.filter((v) => v != null).length)),
                              )
                            : t.none
                    }
                    className='mt-6 rounded-lg border border-dashed border-(--mz-border)'
                >
                    {lines.length ? d.collecting : undefined}
                </EmptyState>
            ) : (
                <>
                    <Plot
                        chart={{...view.chart, lines: visible}}
                        history={view.source}
                        family={family}
                        show={show}
                        span={span}
                        format={view.format}
                        title={title}
                        slow={latencyFamily && show === 'ms' ? slow : cdn?.line}
                        cdnThrough={cdn?.line ?? cdnThrough}
                        rename={renameIn(
                            q.data,
                            view.chart.start,
                            view.chart.start + view.chart.times.length * view.chart.step,
                        )}
                        renamedTo={subject}
                        lineName={name}
                    />
                    {load && strip && busy.length > 0 && (
                        <>
                            <p className='k-t-meta mt-6'>{d.strip}</p>
                            <Plot
                                chart={{...strip, lines: busy}}
                                history={load}
                                family='cpu'
                                show='up'
                                span={span}
                                format={(v) => fig(v, '%')}
                                title={d.strip}
                                cdnThrough={cdnThrough}
                                rename={null}
                                renamedTo={subject}
                                lineName={loadName}
                                strip
                            />
                        </>
                    )}
                    <Stats
                        lines={visible}
                        rows={view.rows}
                        span={span}
                        name={name}
                    />
                </>
            )}
        </DialogFrame>
    )
}

/** A line's name as its chip and readout say it: a CDN's by the name its relay gives it, or on its page by host. */
function useLineName(hosts = false) {
    const cdn = useCdnName()
    return (id: string) =>
        id.startsWith('cdn:') ? (hosts ? id.slice(4) : t.cdnTitle(cdn(id.slice(4)))) : id.split('/').join(' · ')
}

type Row = {label: string; cell: (line: Line) => ReactNode}

/** The chart, the history its readout counts readings in, how its values read, and the table's columns. */
function build(
    current: History,
    previous: History,
    family: Family,
    id: string,
    show: Show,
    stat: Stat,
    span: Span,
): {chart: Chart; source: History; format: Format; rows: Row[]} {
    const target = family === 'target'
    const base = target ? pick(current, id) : current
    const before = target ? pick(previous, id) : previous
    const fam = target ? 'path' : family
    const points = (h: History, line: Line, ms = false) => h.series[`${seriesOf(fam, line.id)}${ms ? '/ms' : ''}`] ?? []
    if (counted(family)) {
        const traffic = family === 'traffic'
        const unit = family === 'cpu' || family === 'mem' ? '%' : ''
        const source = coarser(base, SHARE_STEP[span])
        const value = traffic ? total : (p: Point) => Math.round(p.mean * 10) / 10
        const c = chart(source, [family], null, value)
        const sum = (ps: Point[]) => ps.reduce((n, p) => n + total(p), 0)
        const avg = (ps: Point[]) => mean(ps.map((p) => p.mean))
        const format: Format = traffic
            ? (v) => (v == null ? en.common.none : fig(...(bytes(v).slice(0, 2) as [number, string])))
            : (v) => fig(v, unit)
        const rows: Row[] = traffic
            ? [
                  {label: d.cols.total, cell: (l) => format(sum(points(base, l)))},
                  {
                      label: d.cols.vs(t.spans[span]),
                      cell: (l) => {
                          const [, unit, scale] = bytes(sum(points(base, l)))
                          const was = points(before, l)
                          return delta(was.length ? (sum(points(base, l)) - sum(was)) / scale : null, unit)
                      },
                  },
              ]
            : [
                  {label: d.cols.latest, cell: (l) => format(points(base, l).at(-1)?.mean ?? null)},
                  {label: d.cols.max, cell: (l) => format(Math.max(0, ...points(base, l).map((p) => p.max)))},
                  {
                      label: d.cols.vs(t.spans[span]),
                      cell: (l) => delta(change(avg(points(base, l)), avg(points(before, l))), unit),
                  },
              ]
        return {chart: c, source, format, rows}
    }
    if (show === 'up') {
        const source = coarser(base, SHARE_STEP[span])
        const c = chart(source, fam === 'path' ? ['path', 'cdn'] : [fam])
        const format: Format = (v) => fig(v, '%')
        const rows: Row[] = [
            {label: d.cols.latest, cell: (l) => fig(l.values.findLast((v) => v != null) ?? null, '%')},
            {label: d.cols.through, cell: (l) => fig(shareOf(points(base, l)), '%')},
            {
                label: d.cols.vs(t.spans[span]),
                cell: (l) => delta(change(shareOf(points(base, l)), shareOf(points(before, l))), '%'),
            },
        ]
        return {chart: c, source, format, rows}
    }
    const c = chart(base, [fam], stat)
    const format: Format = (v) => fig(v, 'ms')
    const ms = (h: History, l: Line) => points(h, l, true)
    const rows: Row[] = [
        {label: d.cols.latest, cell: (l) => fig(ms(base, l).at(-1)?.[stat] ?? null, 'ms')},
        // ponytail: the median of the steps' medians and the p90 of their p90s, near the readings' own.
        {
            label: d.cols.p50,
            cell: (l) =>
                fig(
                    quantile(
                        ms(base, l).map((p) => p.p50),
                        0.5,
                    ),
                    'ms',
                ),
        },
        {
            label: d.cols.p90,
            cell: (l) =>
                fig(
                    quantile(
                        ms(base, l).map((p) => p.p90),
                        0.9,
                    ),
                    'ms',
                ),
        },
        {
            label: d.cols.max,
            cell: (l) => fig(ms(base, l).length ? Math.max(...ms(base, l).map((p) => p.max)) : null, 'ms'),
        },
        {label: d.cols.through, cell: (l) => fig(shareOf(points(base, l)), '%')},
        {
            label: d.cols.vs(t.spans[span]),
            cell: (l) =>
                delta(change(mean(ms(base, l).map((p) => p[stat])), mean(ms(before, l).map((p) => p[stat]))), 'ms'),
        },
    ]
    return {chart: c, source: base, format, rows}
}

const delta = (v: number | null, unit: string) =>
    v == null ? (
        <span className='k-muted'>{en.common.none}</span>
    ) : (
        <span className='k-delta'>{formatDelta(v, unit)}</span>
    )

/** Each series' figures over the range; a CDN's named apart from its host, the host after it. */
function Stats({lines, rows, span, name}: {lines: Line[]; rows: Row[]; span: Span; name: (id: string) => string}) {
    return (
        <table className='k-matrix md-stats'>
            <thead>
                <tr>
                    <th
                        scope='col'
                        className='is-left'
                    >
                        {d.cols.over(t.spans[span])}
                    </th>
                    {rows.map((r) => (
                        <th
                            key={r.label}
                            scope='col'
                        >
                            {r.label}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {lines.map((l) => (
                    <tr key={l.id}>
                        <th
                            scope='row'
                            className='k-matrix__row is-left'
                        >
                            <span className='inline-flex items-center'>
                                <span
                                    className='md-sw'
                                    style={{background: colour(l.slot)}}
                                />
                                {name(l.id)}
                                {l.id.startsWith('cdn:') && name(l.id) !== l.id.slice(4) && (
                                    <span className='k-mono k-dim ml-2'>{l.id.slice(4)}</span>
                                )}
                            </span>
                        </th>
                        {rows.map((r) => (
                            <td key={r.label}>{r.cell(l)}</td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    )
}

const W = 1000
const H = 300

/** The plot: grid, lines (a fade under one alone), gaps hatched, the rename marked, a crosshair with its readout. */
export function Plot({
    chart: c,
    history,
    family,
    show,
    span,
    format,
    title,
    slow,
    cdnThrough,
    rename,
    renamedTo,
    lineName,
    strip,
}: {
    chart: Chart
    history: History
    family: Family
    show: Show
    span: Span
    format: Format
    title: string
    /** The slow line, drawn dashed where it falls in the plot. */
    slow?: number
    /** A CDN's share under this reads red in the readout; any other share under 100. */
    cdnThrough: number
    rename: {at?: number | null; was: string} | null
    renamedTo: string
    /** Each line's name in the readout, where its id doesn't say it: a CDN page's hosts. */
    lineName?: (id: string) => string
    /** A strip under another chart: low, its axis at 0, 50 and 100. */
    strip?: boolean
}) {
    const named = useLineName()
    const name = lineName ?? named
    const fade = useId()
    const [at, setAt] = useState<number | null>(null)
    const {times, start, step, lines} = c
    const last = Math.max(1, times.length - 1)
    // A share through runs 0 to 100 in fives, as CPU and memory do; else a nice step, about five of them, up to the
    // highest value.
    const through = show === 'up' && !counted(family)
    const percent = through || family === 'cpu' || family === 'mem'
    const most = Math.max(0, ...lines.flatMap((l) => l.values.filter((v): v is number => v != null)))
    const tick = percent ? (strip ? 50 : 20) : niceMax([most / 5])
    const top = percent ? 100 : Math.max(1, Math.ceil(most / tick)) * tick
    // Traffic is bytes moved per step: a bar in the middle of each step's slot, the first and last whole. A level's
    // points run edge to edge.
    const bars = family === 'traffic'
    const slots = Math.max(1, times.length)
    const along = (k: number) => k / (bars ? slots : last)
    const pos = (i: number) => along(bars ? i + 0.5 : i)
    const x = (i: number) => pos(i) * W
    const y = (v: number) => H * (1 - v / top)
    const pct = (i: number) => `${pos(i) * 100}%`
    const end = start + last * step
    const timeAt = (s: number) => pos((s - start) / (step || 1))
    const band = (W / slots) * 0.7
    const point = (e: PointerEvent<HTMLDivElement>) => {
        const box = e.currentTarget.getBoundingClientRect()
        const f = (e.clientX - box.left) / (box.width || 1)
        setAt(nearest(c, bars ? Math.min(slots - 1, Math.max(0, Math.floor(f * slots))) : Math.round(f * last)))
    }
    const key = (e: KeyboardEvent) => {
        const move: Record<string, () => number | null> = {
            ArrowLeft: () => (at == null ? nearest(c, last) : (nearest(c, at, -1) ?? at)),
            ArrowRight: () => (at == null ? nearest(c, 0) : (nearest(c, at, 1) ?? at)),
            Home: () => nearest(c, 0),
            End: () => nearest(c, last),
        }
        const to = move[e.key]
        if (!to) return
        e.preventDefault()
        setAt(to())
    }
    // Steps with nothing read in any series shown, between readings, a band at least GAP_BAND long.
    const read = times.map((_, i) => lines.some((l) => l.values[i] != null))
    const firstRead = read.indexOf(true)
    const lastRead = read.lastIndexOf(true)
    const gaps: [number, number][] = []
    for (let i = firstRead + 1; i < lastRead; i++) {
        if (read[i]) continue
        let j = i
        while (j < lastRead && !read[j]) j++
        if ((j - i + 1) * step >= GAP_BAND) gaps.push([i - 1, j])
        i = j
    }
    const yTicks = Array.from({length: Math.round(top / tick) + 1}, (_, k) => k * tick)
    const n = at == null ? 0 : Math.max(0, ...lines.map((l) => countAt(history, family, l.id, show, times[at] ?? 0)))
    const frac = at == null ? 0 : pos(at)
    return (
        <div
            className={cn('md-chart', strip && 'md-chart--strip')}
            tabIndex={0}
            role='group'
            aria-label={`${title}. ${d.keysLabel}`}
            onKeyDown={key}
            onBlur={() => setAt(null)}
        >
            <div
                className='md-y'
                aria-hidden
            >
                {yTicks.map((v) => (
                    <span
                        key={v}
                        style={{top: `${(1 - v / top) * 100}%`}}
                    >
                        {format(v)}
                    </span>
                ))}
            </div>
            <div
                className='md-plot'
                onPointerMove={point}
                onPointerLeave={() => setAt(null)}
            >
                {gaps.map(([a, b]) => (
                    <span
                        key={a}
                        className='md-gap'
                        style={{left: pct(a), width: `${along(b - a) * 100}%`}}
                        aria-hidden
                    />
                ))}
                <svg
                    viewBox={`0 0 ${W} ${H}`}
                    preserveAspectRatio='none'
                    aria-hidden
                >
                    <defs>
                        <linearGradient
                            id={fade}
                            x1='0'
                            x2='0'
                            y1='0'
                            y2='1'
                        >
                            <stop
                                offset='0%'
                                stopColor={colour(lines[0]?.slot ?? 0)}
                                stopOpacity={0.28}
                            />
                            <stop
                                offset='100%'
                                stopColor={colour(lines[0]?.slot ?? 0)}
                                stopOpacity={0}
                            />
                        </linearGradient>
                    </defs>
                    {yTicks.map((v) => (
                        <line
                            key={v}
                            x1={0}
                            x2={W}
                            y1={y(v)}
                            y2={y(v)}
                            className='md-grid'
                        />
                    ))}
                    {slow != null && slow <= top && (
                        <line
                            x1={0}
                            x2={W}
                            y1={y(slow)}
                            y2={y(slow)}
                            className='k-spark__mark'
                        />
                    )}
                    {bars &&
                        lines.map((l, k) =>
                            l.values.map((v, i) =>
                                v == null || v <= 0 ? null : (
                                    <rect
                                        key={`${l.id}-${i}`}
                                        x={x(i) - band / 2 + (k * band) / lines.length}
                                        y={y(v)}
                                        width={band / lines.length}
                                        height={H - y(v)}
                                        fill={colour(l.slot)}
                                        className='md-bar'
                                    />
                                ),
                            ),
                        )}
                    {!bars &&
                        lines.length === 1 &&
                        lines[0]?.runs
                            .filter((r) => r.length > 1)
                            .map((r) => (
                                <path
                                    key={`fill-${r[0]?.[0]}`}
                                    d={`M${x(r[0]?.[0] ?? 0)} ${H} ${r.map(([i, v]) => `L${x(i)} ${y(v)}`).join(' ')} L${x(r.at(-1)?.[0] ?? 0)} ${H} Z`}
                                    fill={`url(#${fade})`}
                                />
                            ))}
                    {!bars &&
                        lines.map((l) =>
                            l.runs.map((r) =>
                                r.length === 1 ? (
                                    <circle
                                        key={`${l.id}-${r[0]?.[0]}`}
                                        cx={x(r[0]?.[0] ?? 0)}
                                        cy={y(r[0]?.[1] ?? 0)}
                                        r={2.5}
                                        fill={colour(l.slot)}
                                    />
                                ) : (
                                    <path
                                        key={`${l.id}-${r[0]?.[0]}`}
                                        d={r.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i)} ${y(v)}`).join(' ')}
                                        stroke={colour(l.slot)}
                                        className='md-line'
                                    />
                                ),
                            ),
                        )}
                </svg>
                {rename?.at != null && rename.at >= start && rename.at <= end && (
                    <span
                        className='k-marker'
                        style={{left: `${timeAt(rename.at) * 100}%`}}
                    >
                        <span className='k-marker__label'>{t.renamedMark(rename.was, renamedTo)}</span>
                    </span>
                )}
                {at != null && (
                    <>
                        <span
                            className='md-cross'
                            style={{left: pct(at)}}
                        />
                        {lines.map((l) => {
                            const v = l.values[at]
                            return v == null ? null : (
                                <span
                                    key={l.id}
                                    className='md-dot'
                                    style={{left: pct(at), top: `${(1 - v / top) * 100}%`, background: colour(l.slot)}}
                                />
                            )
                        })}
                        <div
                            className='k-tooltip md-readout'
                            style={
                                frac > 0.5
                                    ? {right: `calc(${(1 - frac) * 100}% + 16px)`}
                                    : {left: `calc(${frac * 100}% + 16px)`}
                            }
                        >
                            <span className='md-readout__time'>{stamp(times[at] ?? 0)}</span>
                            {lines.map((l) => {
                                const v = l.values[at] ?? null
                                return (
                                    <span
                                        key={l.id}
                                        className='md-readout__row'
                                    >
                                        <span
                                            className='md-sw'
                                            style={{background: colour(l.slot)}}
                                        />
                                        {name(l.id)}
                                        <b
                                            className={
                                                through && v != null && v < (l.id.startsWith('cdn:') ? cdnThrough : 100)
                                                    ? 'k-status--bad'
                                                    : undefined
                                            }
                                        >
                                            {format(v)}
                                        </b>
                                    </span>
                                )
                            })}
                            <span className='k-muted'>{d.readingsIn(n, step)}</span>
                        </div>
                    </>
                )}
            </div>
            <div
                className='md-x'
                aria-hidden
            >
                {ticks(start, end, span).map((tk) => (
                    <span
                        key={tk.at}
                        style={{left: `${timeAt(tk.at) * 100}%`}}
                    >
                        {tk.label}
                    </span>
                ))}
            </div>
        </div>
    )
}

/** How many readings a line's step at `at` holds. */
function countAt(h: History, family: Family, id: string, show: Show, at: number) {
    const ms = show === 'ms' && !id.startsWith('cdn:') && !counted(family)
    const fam = family === 'target' ? 'path' : family
    return h.series[`${seriesOf(fam, id)}${ms ? '/ms' : ''}`]?.find((p) => p.at === at)?.n ?? 0
}
