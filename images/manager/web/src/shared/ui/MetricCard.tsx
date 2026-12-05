import {cn} from '@morze/ui'
import {CircleX, Maximize2, TriangleAlert} from 'lucide-react'
import type {ReactNode} from 'react'

import {en} from '@/shared/i18n/en'
import {useSlow} from '@/shared/slow'

import {Skeleton} from './EmptyState'
import {Sparkline} from './Sparkline'
import {Hint} from './Tip'

/** A change since the previous span, signed with a real minus: "+4 ms", "−3 ms", "±0". */
export function formatDelta(delta: number, unit = ''): string {
    const n = Math.round(delta * 10) / 10
    const suffix = unit ? ` ${unit}` : ''
    if (n === 0) return `±0${suffix}`
    return `${n > 0 ? '+' : '−'}${Math.abs(n)}${suffix}`
}

/** Under this many known points a card says it is collecting, rather than drawing a lone dot. */
const TREND_FROM = 3

type Props = {
    title: ReactNode
    /** The card's tooltip, on hover and focus: what its title shortened, a host behind a name. */
    hint?: ReactNode
    /** The latest value; a dash when there is none. */
    value: ReactNode
    unit?: string
    /** The change since the previous span, in `deltaUnit` (else `unit`). Muted unless the card is warn or bad. */
    delta?: number | null
    deltaUnit?: string
    /** The trend behind the value, oldest first; null where nothing was read. Without, a figure alone. */
    series?: (number | null)[]
    /** What the trend shows, for a screen reader. */
    seriesLabel?: string
    /** The trend is a volume per step: bars, not a line. */
    bars?: boolean
    /** The foot's left: the span, "24 h · p50". */
    foot?: ReactNode
    /** How many readings the trend holds, on the foot's right. */
    readings?: number
    tone?: 'warn' | 'bad'
    /** A latency in ms: the slow line over the trend, and amber past it (unless `tone` says otherwise). */
    latency?: boolean
    /** Who read the latency, and of what: the canary's own slow line there, else the default. */
    canary?: string
    target?: string
    /** A moment on the trend, 0 to 1 along it: a rename, say. */
    marker?: {at: number; label?: ReactNode}
    /** Makes the whole card a button that opens the detail; the caller draws the dialog. */
    onClick?: () => void
    loading?: boolean
    className?: string
}

/**
 * A figure as it is now: the value, its change, its trend and a foot. Clicked, it opens the detail on demand: the
 * cards are the summary, the chart waits behind them.
 */
export function MetricCard({
    title,
    hint,
    value,
    unit,
    delta,
    deltaUnit,
    series,
    seriesLabel,
    bars,
    foot,
    readings,
    tone,
    latency,
    canary,
    target,
    marker,
    onClick,
    loading,
    className,
}: Props) {
    const slow = useSlow()(canary, target)
    const known = series?.filter((v): v is number => v != null) ?? []
    const collecting = !!series && known.length < TREND_FROM
    const latest = known.at(-1)
    const shade = tone ?? (latency && latest != null && latest > slow ? 'warn' : undefined)
    const Box = onClick ? 'button' : 'div'
    const cls = cn('k-metric', collecting && 'k-metric--collecting', !onClick && 'k-metric--static', className)
    if (loading)
        return (
            <div className={cn('k-metric k-metric--static', className)}>
                <Skeleton className='w-24' />
                <Skeleton className='h-5 w-18' />
                <Skeleton className='h-8' />
                <Skeleton className='h-2.5 w-30' />
            </div>
        )
    const card = (
        <Box
            {...(onClick ? {type: 'button', onClick} : {})}
            className={cls}
        >
            <span className='k-metric__head'>
                {shade ? (
                    <span className={cn('k-status', `k-status--${shade}`)}>
                        {shade === 'bad' ? <CircleX className='k-icon' /> : <TriangleAlert className='k-icon' />}
                        {title}
                    </span>
                ) : (
                    title
                )}
                {onClick && (
                    <span className='k-metric__open'>
                        <Maximize2 className='k-icon k-icon--sm' />
                    </span>
                )}
            </span>
            <span className='k-metric__value'>
                {value ?? en.common.none}
                {unit && value != null && <span className='k-unit'>{unit}</span>}
                {delta != null && !collecting && (
                    <span className={cn('k-delta', shade && `k-delta--${shade}`)}>
                        {formatDelta(delta, deltaUnit ?? unit)}
                    </span>
                )}
            </span>
            {collecting && <span className='k-collecting'>{en.kit.collecting(known.length)}</span>}
            {series && !collecting && (
                <span className={cn('k-metric__spark', marker && 'k-metric__spark--marked')}>
                    <Sparkline
                        values={series}
                        tone={shade}
                        threshold={latency ? slow : undefined}
                        bars={bars}
                        ariaLabel={seriesLabel ?? (typeof title === 'string' ? title : undefined)}
                    />
                    {marker && (
                        <span
                            className='k-marker'
                            style={{left: `${Math.min(1, Math.max(0, marker.at)) * 100}%`}}
                        >
                            {marker.label && <span className='k-marker__label'>{marker.label}</span>}
                        </span>
                    )}
                </span>
            )}
            {(foot || readings != null || collecting) && (
                <span className='k-metric__foot'>
                    <span>{foot}</span>
                    <span>{collecting ? en.kit.trendAfter : readings != null && en.kit.readings(readings)}</span>
                </span>
            )}
        </Box>
    )
    return hint ? <Hint content={hint}>{card}</Hint> : card
}
