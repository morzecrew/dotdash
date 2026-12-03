import {cn} from '@morze/ui'

import type {StatusTone} from './status'

const W = 100

/**
 * A series as SVG path data in a W × `height` box, scaled from its own lowest to highest value (a flat series sits in
 * the middle). Nulls break the line; a point with no neighbour becomes a dot, as a path of one point draws nothing.
 */
export function sparkPaths(values: (number | null)[], height: number) {
    const known = values.filter((v): v is number => v != null)
    const lo = Math.min(...known)
    const hi = Math.max(...known)
    const pad = 1.5
    const x = (i: number) => (values.length > 1 ? (i / (values.length - 1)) * W : W / 2)
    const y = (v: number) => (hi > lo ? pad + (1 - (v - lo) / (hi - lo)) * (height - 2 * pad) : height / 2)
    const runs: [number, number][][] = []
    let run: [number, number][] = []
    values.forEach((v, i) => {
        if (v == null) {
            if (run.length) runs.push(run)
            run = []
        } else run.push([x(i), y(v)])
    })
    if (run.length) runs.push(run)
    const fix = (n: number) => Number(n.toFixed(2))
    const lines = runs.filter((r) => r.length > 1)
    const line = lines.map((r) => r.map(([px, py], i) => `${i ? 'L' : 'M'}${fix(px)} ${fix(py)}`).join(' ')).join(' ')
    // x only grows along a run: its first point is its leftmost, its last its rightmost.
    const area = lines
        .map((r) => {
            const xs = r.map(([px]) => fix(px))
            const top = r.map(([px, py]) => `L${fix(px)} ${fix(py)}`).join(' ')
            return `M${Math.min(...xs)} ${height} ${top} L${Math.max(...xs)} ${height} Z`
        })
        .join(' ')
    const dots = runs.flatMap((r) => (r.length === 1 ? r : []))
    return {line, area, dots}
}

const STROKE: Record<StatusTone, string> = {
    ok: 'var(--mz-success)',
    warn: 'var(--mz-warning)',
    bad: 'var(--mz-danger)',
    info: 'var(--mz-info)',
    idle: 'var(--mz-primary)',
}

type Props = {
    values: (number | null)[]
    /** What the line says, for a screen reader: "Latency over 24 hours, 31 to 44 ms". */
    ariaLabel: string
    tone?: StatusTone
    /** A soft fill under the line. */
    area?: boolean
    height?: number
    className?: string
}

/** A small trend line, as wide as its box; idle draws in the primary colour. Nothing to draw, nothing shown. */
export function Sparkline({values, ariaLabel, tone = 'idle', area, height = 28, className}: Props) {
    if (!values.some((v) => v != null)) return null
    const {line, area: fill, dots} = sparkPaths(values, height)
    const stroke = STROKE[tone]
    return (
        <svg
            role='img'
            aria-label={ariaLabel}
            viewBox={`0 0 ${W} ${height}`}
            preserveAspectRatio='none'
            className={cn('block w-full overflow-visible', className)}
            style={{height}}
        >
            {area && fill && (
                <path
                    d={fill}
                    fill={stroke}
                    fillOpacity={0.12}
                />
            )}
            {line && (
                <path
                    d={line}
                    fill='none'
                    stroke={stroke}
                    strokeWidth={1.5}
                    strokeLinejoin='round'
                    strokeLinecap='round'
                    vectorEffect='non-scaling-stroke'
                />
            )}
            {/* A round cap on a zero-length stroke: a circle would stretch with the box. */}
            {dots.map(([cx, cy]) => (
                <path
                    key={`${cx},${cy}`}
                    d={`M${cx} ${cy}h0`}
                    stroke={stroke}
                    strokeWidth={3}
                    strokeLinecap='round'
                    vectorEffect='non-scaling-stroke'
                />
            ))}
        </svg>
    )
}
