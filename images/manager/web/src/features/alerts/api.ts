import {queryOptions} from '@tanstack/react-query'

import {api, unwrap} from '@/shared/api/client'

export const alertsQuery = queryOptions({
    queryKey: ['alerts'],
    queryFn: () => unwrap(api.GET('/api/alerts')),
})

/** The chat (null clears it) and the bot's token: unset keeps it, "" drops it, which turns alerts off. */
export const setAlerts = (body: {chat: string | null; token?: string}) => unwrap(api.PUT('/api/alerts', {body}))

export const testAlerts = () => unwrap(api.POST('/api/alerts/test'))
