import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

export type IpCheck = Schemas['IpCheck']

export const cleanIpQuery = queryOptions({
    queryKey: ['cleanip'],
    queryFn: () => unwrap(api.GET('/api/cleanip')),
})

/** The key the servers' exits are looked up with: "" drops it, which stops the lookups. */
export const setCleanIp = (key: string) => unwrap(api.PUT('/api/cleanip', {body: {key}}))

export const ipapiQuery = queryOptions({
    queryKey: ['ipapi'],
    queryFn: () => unwrap(api.GET('/api/ipapi')),
})

/** ipapi.is's key, as CleanIP's. */
export const setIpapi = (key: string) => unwrap(api.PUT('/api/ipapi', {body: {key}}))

/** An exit's report on CleanIP's site, which needs no key. */
export const reportUrl = (exit: string) => `https://cleanip.io/${exit.split(' ').at(-1)}`

/** CleanIP's word in a line: "71 · B · Datacenter IP · Broadcast IP". */
export const checkLine = (c: IpCheck) =>
    [c.score != null && `${c.score}`, c.grade, c.usage_label, c.origin_label].filter(Boolean).join(' · ')

/** What CleanIP finds it to be, of a proxy, a VPN and Tor; null when none. */
export function checkFlags(c: IpCheck): string | null {
    const f = en.cleanip.flags
    const on = (['proxy', 'vpn', 'tor'] as const).filter((k) => c[k]).map((k) => f[k])
    return on.length ? en.cleanip.listed(on.join(', ')) : null
}
