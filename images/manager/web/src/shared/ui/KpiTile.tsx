import {cn} from '@morze/ui'
import {createLink} from '@tanstack/react-router'
import {CircleX, Info, TriangleAlert} from 'lucide-react'
import type {ComponentProps, ReactNode} from 'react'

import {Skeleton} from './EmptyState'

type Parts = {
    label: ReactNode
    value: ReactNode
    /** Smaller and muted after the value: "ms", "of 6", "days". */
    unit?: ReactNode
    /** The muted line under it. */
    sub?: ReactNode
    /** "−3 ms since yesterday"'s figure: muted, or the tile's tone when it has one. */
    delta?: ReactNode
    /** A <Sparkline />: 72 × 24 beside the value, or full width in a wide tile. */
    trend?: ReactNode
    /** The wide tile's head, right of the label: its span, "24 h". */
    meta?: ReactNode
    /** Under the value: a link-button ("Update to 0.26.0"). */
    action?: ReactNode
    /**
     * warn, bad and info: an icon before the label, the value and the sub line in the tone; muted: a value not read
     * yet.
     */
    tone?: 'warn' | 'bad' | 'info' | 'muted'
    /** The Overview's trend tile, spanning more columns. */
    wide?: boolean
    loading?: boolean
}

function body({label, value, unit, sub, delta, trend, meta, action, tone, wide, loading}: Parts) {
    const Mark = tone === 'warn' ? TriangleAlert : tone === 'bad' ? CircleX : tone === 'info' ? Info : null
    const head = (
        <span className='k-kpi__label'>
            {Mark && <Mark className='k-icon k-icon--sm' />}
            {label}
        </span>
    )
    // The label is known before the figure: it stays while the value loads.
    if (loading)
        return (
            <>
                {head}
                <Skeleton className='my-0.5 h-5 w-16' />
                {wide ? <Skeleton className='h-11' /> : <Skeleton className='h-2.5 w-30' />}
            </>
        )
    const figure = (
        <span className='k-kpi__value'>
            {value}
            {unit && <span className='k-unit'>{unit}</span>}
        </span>
    )
    const change = delta && (
        <span className={cn('k-delta', (tone === 'warn' || tone === 'bad') && `k-delta--${tone}`)}>{delta}</span>
    )
    const line = (wide ? sub : change || sub) && (
        <span className={cn('k-kpi__sub', tone && tone !== 'muted' && `k-kpi__sub--${tone}`)}>
            {!wide && change}
            {sub}
        </span>
    )
    if (wide)
        return (
            <>
                <span className='k-kpi__head'>
                    {head}
                    {meta && <span className='k-t-meta'>{meta}</span>}
                </span>
                <span className='k-kpi__row'>
                    {figure}
                    {change}
                </span>
                {trend}
                {line}
            </>
        )
    return (
        <>
            {head}
            {trend ? (
                <span className='k-kpi__trend'>
                    {figure}
                    {trend}
                </span>
            ) : (
                figure
            )}
            {action}
            {line}
        </>
    )
}

const tileClass = ({tone, wide}: Parts, className?: string) =>
    cn('k-kpi', wide && 'k-kpi--wide', tone && `k-kpi--${tone}`, className)

/** A key figure on the page, never inside a card: label, value with a muted unit, then a sub line or a trend. */
export function KpiTile({className, ...props}: Parts & {className?: string}) {
    return <div className={tileClass(props, className)}>{body(props)}</div>
}

function KpiAnchor({
    label,
    value,
    unit,
    sub,
    delta,
    trend,
    meta,
    action,
    tone,
    wide,
    loading,
    className,
    ...props
}: Parts & Omit<ComponentProps<'a'>, keyof Parts>) {
    const parts = {label, value, unit, sub, delta, trend, meta, action, tone, wide, loading}
    return (
        <a
            className={tileClass(parts, className)}
            {...props}
        >
            {body(parts)}
        </a>
    )
}

/** A KpiTile that opens where its figure comes from: `<KpiTileLink to='/machines' … />`. */
export const KpiTileLink = createLink(KpiAnchor)
