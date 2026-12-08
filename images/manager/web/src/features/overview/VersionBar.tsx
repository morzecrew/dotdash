import {shownName, type Machine} from '@/features/machines/api'
import type {NetworkView} from '@/features/network/api'
import {en} from '@/shared/i18n/en'

import {byRelease, held, shades} from './overview'

const t = en.overview

/**
 * What runs where, as one bar: a segment per release, hatched where its machines are held, and a legend under it with
 * each release's count, or with names its machines; of kinds, dotdash's unless given (the cover apps').
 */
export function VersionBar({
    machines,
    network,
    names,
    kinds,
}: {
    machines: Machine[]
    network: NetworkView
    names?: boolean
    kinds?: readonly string[]
}) {
    const groups = byRelease(machines, kinds)
    if (!groups.length) return null
    const shade = shades(machines, network, kinds)
    const parts = groups.map(([version, ms]) => ({
        version,
        ms,
        held: ms.filter((m) => held(m, network)),
        shade: shade(version),
    }))
    const swatch = (p: (typeof parts)[number]) =>
        p.held.length === p.ms.length ? 'k-swatch k-swatch--held' : `k-swatch k-swatch--${p.shade}`
    const bar = (
        <div
            className='k-bar'
            role='img'
            aria-label={parts.map((p) => t.onRelease(p.ms.length, p.version, p.held.length)).join(', ')}
        >
            {parts.flatMap((p) => [
                p.ms.length > p.held.length && (
                    <span
                        key={p.version}
                        className={`k-bar__seg k-bar__seg--${p.shade}`}
                        style={{flex: p.ms.length - p.held.length}}
                    />
                ),
                p.held.length > 0 && (
                    <span
                        key={`${p.version}-held`}
                        className='k-bar__seg k-bar__seg--held'
                        style={{flex: p.held.length}}
                    />
                ),
            ])}
        </div>
    )
    // With names it sits in an Updates kind row, whose grid places the bar and the legend side by side.
    if (names)
        return (
            <>
                {bar}
                <div className='up-kind__legend'>
                    {parts.map((p) => {
                        const all = p.held.length === p.ms.length
                        return (
                            <span key={p.version}>
                                <span className={swatch(p)} />
                                <b>{p.version}</b>
                                {p.ms.map(shownName).join(', ')}
                                {all && `, ${t.heldWord}`}
                            </span>
                        )
                    })}
                </div>
            </>
        )
    return (
        <div className='flex flex-col gap-2'>
            {bar}
            <div className='k-legend'>
                {parts.map((p) => (
                    <span
                        key={p.version}
                        className='k-legend__item'
                    >
                        <span className={swatch(p)} />
                        {t.legendCount(p.version, p.ms.length, p.held.length)}
                    </span>
                ))}
            </div>
        </div>
    )
}
