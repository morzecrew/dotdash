import {
    ChartContainer,
    ChartLegendContent,
    ChartTooltipContent,
    ToggleGroup,
    ToggleGroupItem,
    useMorzeTheme,
    type ChartConfig,
} from '@morze/ui'
import {useQuery} from '@tanstack/react-query'
import {useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent} from 'react'

import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {MetricCard} from '@/shared/ui/MetricCard'

import type {Machine} from './api'
import {
    cards,
    chart,
    coarser,
    halves,
    historyQuery,
    nearest,
    niceMax,
    pick,
    SHARE_STEP,
    targetCards,
    type Card,
    type Chart,
    type History,
    type Span,
    type Stat,
} from './history'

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
/** A card's family: a server's or relay's paths, upstreams and legs; a canary's targets. */
type Family = 'path' | 'upstream' | 'leg' | 'target'
type Group = {family: Family; title: string; cards: Card[] | null; empty: string}

/**
 * Trends, where the overview is now: a card per path (as one canary read them: a canary near and one far read
 * different latencies), upstream line or leg, or on a canary's page per target, each with its latest value, its
 * change since the span before and its trend; a card picked is drawn in the chart under them.
 */
export function MachineHistory({machine: m}: {machine: Machine}) {
    const [span, setSpan] = useState<Span>('day')
    const [stat, setStat] = useState<Stat>('p50')
    const [measure, setMeasure] = useState<Unit>('ms')
    const [picked, setPicked] = useState<string | null>(null)
    const [focus, setFocus] = useState<{family: Family; id: string} | null>(null)
    const own = m.kind === 'canary'
    const watchers = own ? [] : (m.watched_by ?? [])
    const canary = picked && watchers.includes(picked) ? picked : watchers[0]
    const q = useQuery(historyQuery(m.name, span, canary))
    const parts = q.data && halves(q.data, span)
    const cur = parts?.current
    // Trends by the hour or more: canaries read about hourly, and a reading alone in its step reads as noise.
    const trend = cur && coarser(cur, SHARE_STEP[span])
    const of = (family: Exclude<Family, 'target'>) =>
        parts && trend ? cards(parts.current, parts.previous, family, stat, trend) : null
    const groups: Group[] = own
        ? [
              {
                  family: 'target',
                  title: t.groups.target,
                  cards: parts && trend ? targetCards(parts.current, parts.previous, trend) : null,
                  empty: t.none,
              },
          ]
        : [
              {family: 'path', title: t.groups.path, cards: of('path'), empty: watchers.length ? t.none : t.unwatched},
              ...(m.kind === 'server'
                  ? [{family: 'upstream' as const, title: t.groups.upstream, cards: of('upstream'), empty: t.none}]
                  : []),
              ...(m.kind === 'relay'
                  ? [{family: 'leg' as const, title: t.groups.leg, cards: of('leg'), empty: t.none}]
                  : []),
          ]
    const first = groups.find((g) => g.cards?.length)
    const shown =
        (focus && groups.find((g) => g.family === focus.family)?.cards?.some((c) => c.id === focus.id) && focus) ||
        (first?.cards?.[0] && {family: first.family, id: first.cards[0].id}) ||
        null
    return (
        <div className='flex flex-col gap-6'>
            <div className='flex flex-wrap items-center gap-x-6 gap-y-3'>
                <Choice
                    label={t.span}
                    value={span}
                    options={(['day', 'week'] as const).map((s) => [s, t.spans[s]])}
                    onChange={setSpan}
                />
                <Choice
                    label={t.stat}
                    value={stat}
                    options={(['p50', 'p90', 'max'] as const).map((s) => [s, t.stats[s]])}
                    onChange={setStat}
                />
                {watchers.length > 1 && canary && (
                    <Choice
                        label={t.canary}
                        value={canary}
                        options={watchers.map((c) => [c, c])}
                        onChange={setPicked}
                    />
                )}
            </div>
            {q.isError && !q.data ? (
                <p className='text-sm text-(--mz-danger-text)'>{errorText(q.error)}</p>
            ) : (
                <div
                    className='flex flex-col gap-6 transition-opacity'
                    style={{opacity: q.isPlaceholderData ? 0.5 : 1}}
                >
                    {groups.map((g) => (
                        <section
                            key={g.family}
                            aria-label={g.title}
                            className='flex flex-col gap-3'
                        >
                            <h3 className='text-sm font-medium'>{g.title}</h3>
                            {!g.cards ? (
                                <p className='text-sm text-(--mz-text-dim)'>{t.loading}</p>
                            ) : !g.cards.length ? (
                                <p className='text-sm text-(--mz-text-dim)'>{g.empty}</p>
                            ) : (
                                <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-4'>
                                    {g.cards.map((c) => (
                                        <TrendCard
                                            key={c.id}
                                            card={c}
                                            family={g.family}
                                            span={span}
                                            selected={shown?.family === g.family && shown.id === c.id}
                                            onClick={() => setFocus({family: g.family, id: c.id})}
                                        />
                                    ))}
                                </div>
                            )}
                        </section>
                    ))}
                    {cur && shown && (
                        <Focus
                            history={cur}
                            focus={shown}
                            span={span}
                            stat={stat}
                            measure={measure}
                            onMeasure={setMeasure}
                        />
                    )}
                </div>
            )}
        </div>
    )
}

function Choice<T extends string>({
    label,
    value,
    options,
    onChange,
}: {
    label: string
    value: T
    options: (readonly [T, string])[]
    onChange: (v: T) => void
}) {
    return (
        <ToggleGroup
            type='single'
            appearance='segmented'
            size='sm'
            aria-label={label}
            value={value}
            onValueChange={(v) => v && onChange(v as T)}
        >
            {options.map(([v, text]) => (
                <ToggleGroupItem
                    key={v}
                    value={v}
                >
                    {text}
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    )
}

function TrendCard({
    card: c,
    family,
    span,
    selected,
    onClick,
}: {
    card: Card
    family: Family
    span: Span
    selected: boolean
    onClick: () => void
}) {
    const target = family === 'target'
    return (
        <MetricCard
            title={c.id}
            value={c.latest ?? en.common.none}
            unit={c.latest === null ? undefined : target ? '%' : 'ms'}
            delta={c.delta}
            foot={c.share !== null && !target ? t.share[family](c.share) : undefined}
            series={c.trend}
            seriesLabel={t.trend(c.id, t.spans[span])}
            className={selected ? 'border-(--mz-primary)' : undefined}
            onClick={onClick}
        />
    )
}

/** The card picked, drawn: its family's lines, the card's own in front; a canary's target, each of its paths. */
function Focus({
    history: h,
    focus,
    span,
    stat,
    measure,
    onMeasure,
}: {
    history: History
    focus: {family: Family; id: string}
    span: Span
    stat: Stat
    measure: Unit
    onMeasure: (u: Unit) => void
}) {
    const target = focus.family === 'target'
    const base = target ? pick(h, focus.id) : h
    const family = target ? 'path' : focus.family
    const latency = chart(base, [family], stat)
    // Nothing went through with a time, a path blocked all span: what went up shows instead.
    const unit = measure === 'ms' && latency.lines.length ? 'ms' : '%'
    const data =
        unit === 'ms' ? latency : chart(coarser(base, SHARE_STEP[span]), family === 'path' ? ['path', 'cdn'] : [family])
    const title = target ? focus.id : t.charts[unit === 'ms' ? 'ms' : 'up'][family]
    return (
        <figure className='flex min-w-0 flex-col gap-2'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
                <figcaption className='text-sm font-medium'>{title}</figcaption>
                <Choice
                    label={t.measure}
                    value={unit}
                    options={[
                        ['ms', t.measures.ms],
                        ['%', t.measures.up],
                    ]}
                    onChange={onMeasure}
                />
            </div>
            {data.lines.length ? (
                <LineChart
                    title={title}
                    data={data}
                    unit={unit}
                    week={span === 'week'}
                    focus={target ? undefined : focus.id}
                />
            ) : (
                <Placeholder text={t.none} />
            )}
        </figure>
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

/**
 * Lines over time on one axis, with a crosshair and a tooltip of every line at the step under the pointer or keys;
 * with focus, that line in front and the rest faded.
 */
function LineChart({
    title,
    data,
    unit,
    week,
    focus,
}: {
    title: string
    data: Chart
    unit: Unit
    week: boolean
    focus?: string
}) {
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
                        {[...lines.filter((l) => l.id !== focus), ...lines.filter((l) => l.id === focus)].map((l) =>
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
                                        strokeOpacity={focus && l.id !== focus ? 0.35 : 1}
                                        strokeWidth={l.id === focus ? 2.5 : 2}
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
