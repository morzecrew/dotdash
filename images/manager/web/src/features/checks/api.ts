import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Check = Schemas['Check']
export type Until = Schemas['Dismiss']['until'] & string

export const checksQuery = queryOptions({
    queryKey: ['checks'],
    queryFn: () => unwrap(api.GET('/api/checks')),
    refetchInterval: 60_000,
})

/** A warning or an unknown set aside for every operator; the checks as they now stand. */
export const dismissCheck = (key: string, until: Until) =>
    unwrap(api.POST('/api/checks/{key}/dismiss', {params: {path: {key}}, body: {until}}))

export const restoreCheck = (key: string) => unwrap(api.DELETE('/api/checks/{key}/dismiss', {params: {path: {key}}}))

/** One support snapshot, every field allowlisted, machines and groups by pseudonym: previewed, then saved. */
export const diagnosticsQuery = queryOptions({
    queryKey: ['diagnostics'],
    queryFn: () => unwrap(api.GET('/api/diagnostics')),
    staleTime: 0,
})

const WORST = ['fail', 'warning', 'unknown'] as const

/** The checks as the page shows them: issues worst first, those set aside, and the rest (pass, n/a). */
export function sortChecks(checks: Check[]) {
    const issue = (c: Check) => (WORST as readonly string[]).includes(c.state)
    return {
        issues: checks
            .filter((c) => issue(c) && !c.dismissed)
            .sort((a, b) => WORST.indexOf(a.state as never) - WORST.indexOf(b.state as never)),
        dismissed: checks.filter((c) => issue(c) && c.dismissed),
        passing: checks.filter((c) => !issue(c)),
    }
}

/** What the nav counts: failing, and warnings no one set aside. */
export const toLookAt = (checks: Check[]) =>
    checks.filter((c) => c.state === 'fail' || (c.state === 'warning' && !c.dismissed)).length
