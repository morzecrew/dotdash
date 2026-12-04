import {useQuery} from '@tanstack/react-query'

import {networkQuery, type NetworkView} from '@/features/network/api'

/** Until the manager's settings are read, and the default of the setting. */
export const SLOW_MS = 300
/** The CDN line's default, in percent through. */
export const CDN_THROUGH = 80

/** The slow line for a latency, in ms, by the canary that read it and its target (a name, or `<name>@<group>`). */
export type SlowOf = (canary?: string | null, target?: string | null) => number

/**
 * The slow lines: a latency over its line reads amber. A canary's own line for a target (its Settings) where it set
 * one, else the manager's default, "Slow path above, by default" (Settings › General). Read only by this UI: nothing of
 * them reaches the machines.
 */
export function slowOf(network?: Pick<NetworkView, 'slow_ms' | 'slow_lines'>): SlowOf {
    const fallback = network?.slow_ms ?? SLOW_MS
    return (canary, target) =>
        (canary && target && network?.slow_lines?.[canary]?.[target.split('@')[0] ?? '']) || fallback
}

export const useSlow = (): SlowOf => slowOf(useQuery(networkQuery).data)

/** The share through, in percent, under which a CDN reads failing: "CDN through below" (Settings › General). */
export const useCdnThrough = (): number => useQuery(networkQuery).data?.cdn_through ?? CDN_THROUGH
