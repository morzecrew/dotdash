import {keepPreviousData, queryOptions} from '@tanstack/react-query'

import {SHARE_STEP, SPANS, type Span} from '@/features/machines/history'
import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Cdn = Schemas['CdnView']
export type CdnHost = Schemas['CdnHostView']
export type CdnState = Cdn['state']
export type Unclaimed = Schemas['UnclaimedHost']
export type Checklist = Schemas['CdnChecklist']
export type HostIn = Schemas['HostIn']
export type NewCdn = Schemas['NewCdn']
export type CdnEdit = Schemas['CdnEdit']

/** Under 'draft': an edit anywhere in the draft refreshes them (draftChanged). The observe loop reads every 10 min. */
export const cdnsQuery = queryOptions({
    queryKey: ['draft', 'cdns'],
    queryFn: () => unwrap(api.GET('/api/cdns')),
    refetchInterval: 60_000,
})

export const unclaimedQuery = queryOptions({
    queryKey: ['draft', 'unclaimed'],
    queryFn: () => unwrap(api.GET('/api/cdns/unclaimed')),
})

/**
 * Its hosts' readings over the span and the one before it, as a machine's history (historyQuery), every canary's or
 * one's, by the share chart's step: `cdn/<host>`, 1 through and 0 not.
 */
export const cdnHistoryQuery = (id: string, span: Span, canary?: string) =>
    queryOptions({
        queryKey: ['cdn-history', id, span, canary ?? null],
        queryFn: () =>
            unwrap(
                api.GET('/api/cdns/{i}/history', {
                    params: {path: {i: id}, query: {span: 2 * SPANS[span], step: SHARE_STEP[span], canary}},
                }),
            ),
        placeholderData: keepPreviousData,
        refetchInterval: 60_000,
    })

export const addCdn = (body: NewCdn) => unwrap(api.POST('/api/cdns', {body}))

/** Each field sent changes: a host sent without `path` keeps its path; `line` is the manager's own, at once. */
export const editCdn = (id: string, body: CdnEdit) =>
    unwrap(api.PATCH('/api/cdns/{i}', {params: {path: {i: id}}, body}))

export const moveCdn = (id: string, of: string) =>
    unwrap(api.POST('/api/cdns/{i}/move', {params: {path: {i: id}}, body: {of}}))

export const pauseCdn = (id: string, paused: boolean) =>
    unwrap(api.POST(paused ? '/api/cdns/{i}/pause' : '/api/cdns/{i}/resume', {params: {path: {i: id}}}))

export const deleteCdn = (id: string) => unwrap(api.DELETE('/api/cdns/{i}', {params: {path: {i: id}}}))

/** Needs a recent sign-in: a door's XHTTP settings carry its relay's CDN path. */
export const cdnChecklist = (id: string) => unwrap(api.GET('/api/cdns/{i}/checklist', {params: {path: {i: id}}}))
