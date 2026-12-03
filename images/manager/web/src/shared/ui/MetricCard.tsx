import {cn, InfoTip} from '@morze/ui'
import type {ReactNode} from 'react'

import {Sparkline} from './Sparkline'
import {Dot, type StatusTone} from './status'

/**
 * A change since the previous span, signed with a real minus: "+4 ms", "−3 ms", "±0 ms". Its tone says whether it
 * went the good way, lower being better unless `higherIsBetter`: a latency up is a warning, a share up is good.
 */
export function formatDelta(delta: number, unit = '', higherIsBetter = false): {text: string; tone: StatusTone} {
    const n = Math.round(delta * 10) / 10
    const suffix = unit ? ` ${unit}` : ''
    if (n === 0) return {text: `±0${suffix}`, tone: 'idle'}
    const better = higherIsBetter ? n > 0 : n < 0
    return {text: `${n > 0 ? '+' : '−'}${Math.abs(n)}${suffix}`, tone: better ? 'ok' : 'warn'}
}

const DELTA_TEXT: Record<StatusTone, string> = {
    ok: 'text-(--mz-success-text)',
    warn: 'text-(--mz-warning-text)',
    bad: 'text-(--mz-danger-text)',
    info: 'text-(--mz-info-text)',
    idle: 'text-(--mz-text-muted)',
}

type Props = {
    title: ReactNode
    /** The latest value; a dash when there is none. */
    value: ReactNode
    unit?: string
    /** The change since the previous span, in `unit`. */
    delta?: number | null
    higherIsBetter?: boolean
    /** A dot before the title. */
    state?: StatusTone
    /** The trend behind the value, oldest first; null where nothing was read. */
    series?: (number | null)[]
    /** What the trend shows, for a screen reader. */
    seriesLabel?: string
    /** Behind an ⓘ beside the title. */
    hint?: ReactNode
    /** A line under the value: "through 99.8 %", "probe-near". */
    sub?: ReactNode
    /** Makes the whole card a button, to focus its chart. */
    onClick?: () => void
    selected?: boolean
    className?: string
}

/** One figure that matters, as it is now: the latest value big, its change and its trend under it. */
export function MetricCard({
    title,
    value,
    unit,
    delta,
    higherIsBetter,
    state,
    series,
    seriesLabel,
    hint,
    sub,
    onClick,
    selected,
    className,
}: Props) {
    const change = delta == null ? null : formatDelta(delta, unit, higherIsBetter)
    const body = (
        <>
            <span className='flex min-w-0 items-center gap-2 text-xs text-(--mz-text-dim)'>
                {state && <Dot tone={state} />}
                <span className='min-w-0 truncate'>{title}</span>
            </span>
            <span className='flex items-baseline gap-1.5'>
                <span className='text-lg leading-6 font-semibold tabular-nums'>{value}</span>
                {unit && <span className='text-xs text-(--mz-text-dim)'>{unit}</span>}
                {change && (
                    <span className={cn('ml-auto text-xs tabular-nums', DELTA_TEXT[change.tone])}>{change.text}</span>
                )}
            </span>
            {sub && <span className='truncate text-xs text-(--mz-text-muted)'>{sub}</span>}
            {series && (
                <Sparkline
                    values={series}
                    tone={state === 'bad' || state === 'warn' ? state : 'idle'}
                    area
                    ariaLabel={seriesLabel ?? (typeof title === 'string' ? title : '')}
                    className='mt-1'
                />
            )}
        </>
    )
    const box = cn(
        'relative flex min-w-0 flex-col gap-1 rounded-(--mz-radius-lg) border bg-(--mz-surface) px-4 py-3.5 text-left',
        selected ? 'border-(--mz-primary)' : 'border-(--mz-border)',
        className,
    )
    // The ⓘ sits outside the button: a button inside a button is not allowed, and each takes its own focus.
    const tip = hint && (
        <InfoTip
            size='sm'
            about={typeof title === 'string' ? title : undefined}
            className='absolute top-3 right-3'
        >
            {hint}
        </InfoTip>
    )
    if (!onClick)
        return (
            <div className={box}>
                {body}
                {tip}
            </div>
        )
    return (
        <div className='relative min-w-0'>
            <button
                type='button'
                onClick={onClick}
                aria-pressed={selected}
                className={cn(box, 'w-full cursor-pointer hover:bg-(--mz-row-hover)')}
            >
                {body}
            </button>
            {tip}
        </div>
    )
}
