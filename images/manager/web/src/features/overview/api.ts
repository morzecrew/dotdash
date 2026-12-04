import {keepPreviousData, queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Activity = Schemas['Activity']
export type FleetHistory = Schemas['FleetHistory']

/** What happened to the network, newest first: deployments, snapshots, Verify, renames, checks changing state. */
export const activityQuery = queryOptions({
    queryKey: ['activity'],
    queryFn: () => unwrap(api.GET('/api/activity')),
    refetchInterval: 60_000,
})

export const FLEET_SPANS = {day: 86_400, week: 7 * 86_400} as const
export type FleetSpan = keyof typeof FLEET_SPANS

/** Every canary's readings across the network over the span, and the span before it: the Overview's trends. */
export const fleetHistoryQuery = (span: FleetSpan) =>
    queryOptions({
        queryKey: ['history', 'fleet', span],
        queryFn: () => unwrap(api.GET('/api/history/fleet', {params: {query: {span: FLEET_SPANS[span]}}})),
        placeholderData: keepPreviousData,
        refetchInterval: 60_000,
    })
