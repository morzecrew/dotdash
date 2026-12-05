import {cn} from '@morze/ui'
import type {ReactNode} from 'react'

import {en} from '@/shared/i18n/en'
import {useSlow} from '@/shared/slow'

import {Tip} from './Tip'

type Props = {
    ms?: number | null
    /** A canary's first request on a new connection, beside ms on a kept one: told in the figure's tip. */
    first?: number | null
    /** Failed: a red dash, and why in its tip ("hysteria2 failed twice in a row: out of eu-b's links until it passes"). */
    failed?: ReactNode
    /** Not tested: a muted en dash, and why in its tip ("not tested: watch-2's network has no IPv6"). */
    untested?: ReactNode
    /** Who read it, and of what (`<name>@<group>` will do): the canary's own slow line there, else the default. */
    canary?: string
    target?: string
    className?: string
}

/**
 * A latency in a matrix, as a table cell: plain tabular ms when fine, amber past the slow line, a red dash when it
 * failed, a muted en dash when not tested. Every exception explains itself in a tip; the table needs no legend.
 */
export function LatencyCell({ms, first, failed, untested, canary, target, className}: Props) {
    const slow = useSlow()(canary, target)
    if (failed)
        return (
            <td className={cn('k-cell--fail', className)}>
                <Tip content={failed}>—</Tip>
            </td>
        )
    if (untested)
        return (
            <td className={cn('k-cell--untested', className)}>
                <Tip content={untested}>–</Tip>
            </td>
        )
    if (ms == null) return <td className={cn('k-cell--untested', className)}>{en.common.none}</td>
    const figure = (
        <>
            {Math.round(ms)}
            <span className='k-unit'>ms</span>
        </>
    )
    const told = first != null && en.kit.first(Math.round(first))
    if (ms <= slow) return <td className={className}>{told ? <Tip content={told}>{figure}</Tip> : figure}</td>
    return (
        <td className={cn('k-cell--slow', className)}>
            <Tip content={told ? `${en.kit.slow(Math.round(ms), slow)} · ${told}` : en.kit.slow(Math.round(ms), slow)}>
                {figure}
            </Tip>
        </td>
    )
}
