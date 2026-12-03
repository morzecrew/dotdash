import type {QueryClient} from '@tanstack/react-query'
import {redirect} from '@tanstack/react-router'

import {fetchStatus, type Status} from './api'

const HOME = {setup: '/setup', locked: '/unlock', unlocked: '/'} as const

/** For a route's `beforeLoad`: on with the vault in `state`, else to the screen its state has. */
export async function requireState(queryClient: QueryClient, state: Status['state']) {
    const status = await fetchStatus(queryClient)
    if (status.state !== state) throw redirect({to: HOME[status.state]})
    return status
}
