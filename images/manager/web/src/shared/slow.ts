import {useQuery} from '@tanstack/react-query'

import {networkQuery} from '@/features/network/api'

/** Until the manager's settings are read, and the default of the setting. */
export const SLOW_MS = 300

/**
 * The slow line, in ms: a latency over it reads amber. The manager's "Slow path above" (Settings › General), read only
 * by this UI: nothing of it reaches the machines.
 */
export const useSlowMs = (): number => useQuery(networkQuery).data?.slow_ms ?? SLOW_MS
