import {queryOptions} from '@tanstack/react-query'

import {api, unwrap} from '@/shared/api/client'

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
