import {cn} from '@morze/ui'
import {useId} from 'react'

const W = 100
const H = 32
const TOP = 4
const BOTTOM = 28

/**
 * A series as SVG path data in the kit's 100 × 32 box: lowest value at y 28, highest at 4, the area closed down to the
 * baseline at 32 (a flat series sits in the middle). Nulls break the line; a point with no neighbour becomes a dot, as
 * a path of one point draws nothing. `mark`: the threshold's y, when the series crosses it.
 */
export function sparkPaths(values: (number | null)[], threshold?: number) {
    const known = values.filter((v): v is number => v != null)
    const lo = Math.min(...known)
    const hi = Math.max(...known)
    const x = (i: number) => (values.length > 1 ? (i / (values.length - 1)) * W : W / 2)
    const y = (v: number) => (hi > lo ? BOTTOM - ((v - lo) / (hi - lo)) * (BOTTOM - TOP) : H / 2)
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
    const area = lines
        .map((r) => {
            const xs = r.map(([px]) => fix(px))
            const top = r.map(([px, py]) => `L${fix(px)} ${fix(py)}`).join(' ')
            return `M${Math.min(...xs)} ${H} ${top} L${Math.max(...xs)} ${H} Z`
        })
        .join(' ')
    const dots = runs.flatMap((r) => (r.length === 1 ? r : []))
    const mark = threshold != null && hi > lo && threshold >= lo && threshold <= hi ? fix(y(threshold)) : null
    return {line, area, dots, mark}
}

/**
 * A volume per step as bars in the same box: each in the middle of its slot, 70 % of it wide, up from the baseline at
 * 32 to the highest at 4. Zero, or nothing read, draws no bar.
 */
export function sparkBars(values: (number | null)[]) {
    const hi = Math.max(0, ...values.filter((v): v is number => v != null))
    const slot = W / Math.max(1, values.length)
    const fix = (n: number) => Number(n.toFixed(2))
    return values.flatMap((v, i) => {
        if (v == null || v <= 0 || hi <= 0) return []
        const h = (v / hi) * (H - TOP)
        return [{x: fix(i * slot + slot * 0.15), y: fix(H - h), width: fix(slot * 0.7), height: fix(h)}]
    })
}

type Props = {
    values: (number | null)[]
    tone?: 'warn' | 'bad'
    /** A dashed line at this value, drawn where the series crosses it: the slow line, say. */
    threshold?: number
    /** What the line says, for a screen reader: "Latency over 24 hours, 31 to 44 ms". Without, it is decoration. */
    ariaLabel?: string
    /** A volume per step (bytes moved), as bars from zero, not a level's line. */
    bars?: boolean
    className?: string
}

/**
 * A small trend, as wide as its box: a crisp line over an area that fades from the line's colour to nothing at the
 * baseline. Nothing known, nothing drawn.
 */
export function Sparkline({values, tone, threshold, ariaLabel, bars, className}: Props) {
    const fade = useId()
    if (!values.some((v) => v != null)) return null
    const label = ariaLabel ? {role: 'img', 'aria-label': ariaLabel} : {'aria-hidden': true}
    if (bars)
        return (
            <svg
                viewBox={`0 0 ${W} ${H}`}
                preserveAspectRatio='none'
                className={cn('k-spark', tone && `k-spark--${tone}`, className)}
                {...label}
            >
                {/* Each bar fades to its foot, as a line's area does. */}
                <defs>
                    <linearGradient
                        id={fade}
                        x1='0'
                        y1='0'
                        x2='0'
                        y2='1'
                    >
                        <stop
                            offset='0'
                            className='k-spark__stop'
                            stopOpacity={0.8}
                        />
                        <stop
                            offset='1'
                            className='k-spark__stop'
                            stopOpacity={0.18}
                        />
                    </linearGradient>
                </defs>
                {sparkBars(values).map((b) => (
                    <rect
                        key={b.x}
                        className='k-spark__bar k-spark__bar--fade'
                        style={{fill: `url("#${fade}")`}}
                        {...b}
                    />
                ))}
            </svg>
        )
    const {line, area, dots, mark} = sparkPaths(values, threshold)
    return (
        <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio='none'
            className={cn('k-spark', tone && `k-spark--${tone}`, className)}
            {...label}
        >
            <defs>
                <linearGradient
                    id={fade}
                    x1='0'
                    y1='0'
                    x2='0'
                    y2='1'
                >
                    <stop
                        offset='0'
                        className='k-spark__stop'
                        stopOpacity={0.28}
                    />
                    <stop
                        offset='1'
                        className='k-spark__stop'
                        stopOpacity={0}
                    />
                </linearGradient>
            </defs>
            {area && (
                <path
                    className='k-spark__area k-spark__area--fade'
                    d={area}
                    style={{fill: `url("#${fade}")`}}
                />
            )}
            {mark != null && (
                <line
                    className='k-spark__mark'
                    x1='0'
                    x2={W}
                    y1={mark}
                    y2={mark}
                />
            )}
            {line && (
                <path
                    className='k-spark__line'
                    d={line}
                />
            )}
            {/* A round cap on a zero-length stroke: a circle would stretch with the box. */}
            {dots.map(([cx, cy]) => (
                <path
                    key={`${cx},${cy}`}
                    d={`M${cx} ${cy}h0`}
                    className='k-spark__line'
                    style={{strokeWidth: 3}}
                />
            ))}
        </svg>
    )
}
