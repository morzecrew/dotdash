import {
    ChartContainer,
    ChartLegendContent,
    ChartTooltipContent,
    Label,
    Switch,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    ToggleGroup,
    ToggleGroupItem,
    useMorzeTheme,
    type ChartConfig,
} from '@morze/ui'
import {useQuery} from '@tanstack/react-query'
import {
    useId,
    useLayoutEffect,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
    type PointerEvent,
} from 'react'

import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

import type {Machine} from './api'
import {chart, coarser, historyQuery, nearest, niceMax, SHARE_STEP, type Chart, type Span, type Stat} from './history'

const t = en.machines.history

/** The categorical slots, light and dark, in their validated order: a line keeps its slot. */
const PALETTE = [
    {light: '#2a78d6', dark: '#3987e5'},
    {light: '#eb6834', dark: '#d95926'},
    {light: '#1baf7a', dark: '#199e70'},
    {light: '#eda100', dark: '#c98500'},
    {light: '#e87ba4', dark: '#d55181'},
    {light: '#008300', dark: '#0ca30c'},
    {light: '#6250d6', dark: '#9085e9'},
    {light: '#e34948', dark: '#e66767'},
]
const PLOT = {top: 8, right: 12, bottom: 22, left: 44, height: 168}

type Unit = '%' | 'ms'

/**
 * A server's or relay's history: its paths as one of its canaries found them (a canary near it and one far read
 * different latencies), a server's upstream lines, a relay's legs.
 */
export function MachineHistory({machine: m}: {machine: Machine}) {
    const [span, setSpan] = useState<Span>('day')
    const [stat, setStat] = useState<Stat>('p50')
    const [table, setTable] = useState(false)
    const [picked, setPicked] = useState<string | null>(null)
    const tableId = useId()
    const watchers = m.watched_by ?? []
    const canary = picked && watchers.includes(picked) ? picked : watchers[0]
    const q = useQuery(historyQuery(m.name, span, canary))
    const h = q.data
    // Shares by the hour or more; latencies at the history's own step.
    const shares = h && coarser(h, SHARE_STEP[span])
    const charts: {title: string; unit: Unit; data: Chart | null; empty?: string}[] = [
        {
            title: t.charts.paths,
            unit: '%',
            data: shares ? chart(shares, ['path', 'cdn']) : null,
            empty: watchers.length ? undefined : t.unwatched,
        },
        {
            title: t.charts.pathsMs,
            unit: 'ms',
            data: h ? chart(h, ['path'], stat) : null,
            empty: watchers.length ? undefined : t.unwatched,
        },
        ...(m.kind === 'server'
            ? [
                  {title: t.charts.upstreams, unit: '%' as Unit, data: shares ? chart(shares, ['upstream']) : null},
                  {title: t.charts.upstreamsMs, unit: 'ms' as Unit, data: h ? chart(h, ['upstream'], stat) : null},
              ]
            : []),
        ...(m.kind === 'relay'
            ? [{title: t.charts.legs, unit: 'ms' as Unit, data: h ? chart(h, ['leg'], stat) : null}]
            : []),
    ]
    return (
        <>
            <div className='flex flex-wrap items-center gap-x-6 gap-y-3'>
                <ToggleGroup
                    type='single'
                    appearance='segmented'
                    size='sm'
                    aria-label={t.span}
                    value={span}
                    onValueChange={(v) => v && setSpan(v as Span)}
                >
                    <ToggleGroupItem value='day'>{t.spans.day}</ToggleGroupItem>
                    <ToggleGroupItem value='week'>{t.spans.week}</ToggleGroupItem>
                </ToggleGroup>
                <ToggleGroup
                    type='single'
                    appearance='segmented'
                    size='sm'
                    aria-label={t.stat}
                    value={stat}
                    onValueChange={(v) => v && setStat(v as Stat)}
                >
                    {(['p50', 'p90', 'max'] as const).map((s) => (
                        <ToggleGroupItem
                            key={s}
                            value={s}
                        >
                            {t.stats[s]}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
                {watchers.length > 1 && (
                    <ToggleGroup
                        type='single'
                        appearance='segmented'
                        size='sm'
                        aria-label={t.canary}
                        value={canary}
                        onValueChange={(v) => v && setPicked(v)}
                    >
                        {watchers.map((c) => (
                            <ToggleGroupItem
                                key={c}
                                value={c}
                            >
                                {c}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                )}
                <span className='flex items-center gap-2'>
                    <Switch
                        id={tableId}
                        checked={table}
                        onCheckedChange={setTable}
                    />
                    <Label htmlFor={tableId}>{t.table}</Label>
                </span>
            </div>
            {q.isError && !h ? (
                <p className='text-sm text-(--mz-danger-text)'>{errorText(q.error)}</p>
            ) : (
                <div
                    className='grid gap-6 transition-opacity lg:grid-cols-2'
                    style={{opacity: q.isPlaceholderData ? 0.5 : 1}}
                >
                    {charts.map((c) => (
                        <figure
                            key={c.title}
                            className='flex min-w-0 flex-col gap-2'
                        >
                            <figcaption className='text-sm font-medium'>{c.title}</figcaption>
                            {!c.data ? (
                                <Placeholder text={t.loading} />
                            ) : !c.data.lines.length ? (
                                <Placeholder text={c.empty ?? t.none} />
                            ) : table ? (
                                <ChartTable
                                    data={c.data}
                                    unit={c.unit}
                                />
                            ) : (
                                <LineChart
                                    title={c.title}
                                    data={c.data}
                                    unit={c.unit}
                                    week={span === 'week'}
                                />
                            )}
                        </figure>
                    ))}
                </div>
            )}
        </>
    )
}

function Placeholder({text}: {text: string}) {
    return (
        <p
            className='flex items-center justify-center rounded-md border border-dashed border-(--mz-border) text-sm text-(--mz-text-dim)'
            style={{height: PLOT.top + PLOT.height + PLOT.bottom}}
        >
            {text}
        </p>
    )
}

const show = (v: number | null, unit: Unit) => (v === null ? en.common.none : unit === '%' ? `${v}%` : `${v} ms`)
const stamp = (at: number) =>
    new Date(at * 1000).toLocaleString('en-GB', {weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'})

/** The x axis's ticks: every 6 hours over a day, each midnight over a week, in local time. */
function ticks(start: number, end: number, week: boolean): number[] {
    const d = new Date(start * 1000)
    d.setMinutes(0, 0, 0)
    const out = []
    for (; d.getTime() <= end * 1000; d.setHours(d.getHours() + 1)) {
        const at = d.getTime() / 1000
        if (at >= start && (week ? d.getHours() === 0 : d.getHours() % 6 === 0)) out.push(at)
    }
    return out
}

const tick = (at: number, week: boolean) =>
    new Date(at * 1000).toLocaleString(
        'en-GB',
        week ? {weekday: 'short', day: 'numeric'} : {hour: '2-digit', minute: '2-digit'},
    )

function useWidth() {
    const ref = useRef<HTMLDivElement>(null)
    const [width, setWidth] = useState(0)
    useLayoutEffect(() => {
        const el = ref.current
        if (!el) return
        const seen = new ResizeObserver((entries) => setWidth(entries[0]?.contentRect.width ?? 0))
        seen.observe(el)
        return () => seen.disconnect()
    }, [])
    return [ref, width] as const
}

/** Lines over time on one axis, with a crosshair and a tooltip of every line at the step under the pointer or keys. */
function LineChart({title, data, unit, week}: {title: string; data: Chart; unit: Unit; week: boolean}) {
    const [ref, width] = useWidth()
    const [at, setAt] = useState<number | null>(null)
    const {resolvedTheme} = useMorzeTheme()
    const {times, start, step, lines} = data
    // Labels alone: the kit's colours come in a <style> the service's CSP refuses, so each slot's is set as a property.
    const config: ChartConfig = Object.fromEntries(lines.map((l) => [`s${l.slot}`, {label: l.id, indicator: 'line'}]))
    const colours = Object.fromEntries(
        lines.map((l) => [`--color-s${l.slot}`, PALETTE[l.slot]?.[resolvedTheme]]),
    ) as CSSProperties
    const top = unit === '%' ? 100 : niceMax(lines.flatMap((l) => l.values.filter((v) => v !== null)))
    const w = Math.max(0, width - PLOT.left - PLOT.right)
    const x = (i: number) => PLOT.left + (times.length > 1 ? (i / (times.length - 1)) * w : 0)
    const xt = (s: number) => x((s - start) / step)
    const y = (v: number) => PLOT.top + PLOT.height * (1 - v / top)
    const last = times.length - 1
    const point = (e: PointerEvent<SVGSVGElement>) => {
        const px = e.clientX - e.currentTarget.getBoundingClientRect().left
        setAt(nearest(data, Math.round(((px - PLOT.left) / (w || 1)) * last)))
    }
    const key = (e: KeyboardEvent) => {
        const by = ({ArrowLeft: -1, ArrowRight: 1} as const)[e.key as 'ArrowLeft' | 'ArrowRight']
        if (by === undefined) return
        e.preventDefault()
        setAt((i) => (i === null ? nearest(data, last) : (nearest(data, i, by) ?? i)))
    }
    return (
        <ChartContainer
            config={config}
            className='flex flex-col gap-2'
            style={colours}
        >
            <div
                ref={ref}
                className='relative rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-(--mz-primary)'
                style={{height: PLOT.top + PLOT.height + PLOT.bottom}}
                tabIndex={0}
                role='group'
                aria-label={`${title}. ${t.keys}`}
                onKeyDown={key}
                onBlur={() => setAt(null)}
            >
                {width > 0 && (
                    <svg
                        width={width}
                        height={PLOT.top + PLOT.height + PLOT.bottom}
                        className='block touch-none'
                        aria-hidden
                        onPointerMove={point}
                        onPointerLeave={() => setAt(null)}
                    >
                        {[0, top / 2, top].map((v) => (
                            <g key={v}>
                                <line
                                    x1={PLOT.left}
                                    x2={PLOT.left + w}
                                    y1={y(v)}
                                    y2={y(v)}
                                    stroke={v ? 'var(--mz-border)' : 'var(--mz-border-strong)'}
                                />
                                <text
                                    x={PLOT.left - 6}
                                    y={y(v)}
                                    dy='0.32em'
                                    textAnchor='end'
                                    className='fill-(--mz-text-muted) text-[11px] tabular-nums'
                                >
                                    {show(v, unit)}
                                </text>
                            </g>
                        ))}
                        {ticks(start, start + last * step, week).map((s) => (
                            <text
                                key={s}
                                x={xt(s)}
                                y={PLOT.top + PLOT.height + 16}
                                textAnchor='middle'
                                className='fill-(--mz-text-muted) text-[11px] tabular-nums'
                            >
                                {tick(s, week)}
                            </text>
                        ))}
                        {at !== null && (
                            <line
                                x1={x(at)}
                                x2={x(at)}
                                y1={PLOT.top}
                                y2={PLOT.top + PLOT.height}
                                stroke='var(--mz-border-strong)'
                            />
                        )}
                        {lines.map((l) =>
                            l.runs.map((run, k) => {
                                const dot = run.length === 1 ? run[0] : undefined
                                return dot ? (
                                    <circle
                                        key={`${l.id}-${k}`}
                                        cx={x(dot[0])}
                                        cy={y(dot[1])}
                                        r={4}
                                        fill={`var(--color-s${l.slot})`}
                                        stroke='var(--mz-surface)'
                                        strokeWidth={2}
                                    />
                                ) : (
                                    <path
                                        key={`${l.id}-${k}`}
                                        d={run.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i)},${y(v)}`).join('')}
                                        fill='none'
                                        stroke={`var(--color-s${l.slot})`}
                                        strokeWidth={2}
                                        strokeLinejoin='round'
                                        strokeLinecap='round'
                                    />
                                )
                            }),
                        )}
                        {at !== null &&
                            lines.map((l) => {
                                const v = l.values[at] ?? null
                                return v === null ? null : (
                                    <circle
                                        key={l.id}
                                        cx={x(at)}
                                        cy={y(v)}
                                        r={4}
                                        fill={`var(--color-s${l.slot})`}
                                        stroke='var(--mz-surface)'
                                        strokeWidth={2}
                                    />
                                )
                            })}
                    </svg>
                )}
                {at !== null && (
                    <div
                        className='pointer-events-none absolute top-0 z-10'
                        style={x(at) > width / 2 ? {right: width - x(at) + 12} : {left: x(at) + 12}}
                    >
                        <ChartTooltipContent
                            active
                            label={stamp(start + at * step)}
                            payload={lines.map((l) => ({
                                dataKey: `s${l.slot}`,
                                value: show(l.values[at] ?? null, unit),
                            }))}
                            indicator='line'
                        />
                    </div>
                )}
            </div>
            {lines.length > 1 && <ChartLegendContent payload={lines.map((l) => ({dataKey: `s${l.slot}`}))} />}
        </ChartContainer>
    )
}

/** The chart's twin: each step with anything read, newest first. */
function ChartTable({data, unit}: {data: Chart; unit: Unit}) {
    const rows = data.times.map((at, i) => ({at, i})).filter(({i}) => data.lines.some((l) => l.values[i] !== null))
    return (
        <div
            className='overflow-auto'
            style={{maxHeight: PLOT.top + PLOT.height + PLOT.bottom + 40}}
        >
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>{t.time}</TableHead>
                        {data.lines.map((l) => (
                            <TableHead
                                key={l.id}
                                numeric
                                className='font-mono text-xs'
                            >
                                {l.id}
                            </TableHead>
                        ))}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.reverse().map(({at, i}) => (
                        <TableRow key={at}>
                            <TableCell className='text-xs whitespace-nowrap'>{stamp(at)}</TableCell>
                            {data.lines.map((l) => (
                                <TableCell
                                    key={l.id}
                                    numeric
                                    className='text-xs tabular-nums'
                                >
                                    {show(l.values[i] ?? null, unit)}
                                </TableCell>
                            ))}
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    )
}
