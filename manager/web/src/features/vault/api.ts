import {queryOptions, type QueryClient} from '@tanstack/react-query'
import {createContext} from 'react'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Status = Schemas['Status']

export const statusQuery = queryOptions({
    queryKey: ['status'],
    queryFn: () => unwrap(api.GET('/api/status')),
})

/** The vault's state as the route guards read it: fresh on every navigation that asks. */
export const fetchStatus = (queryClient: QueryClient) => queryClient.fetchQuery({...statusQuery, staleTime: 2_000})

export const setup = (code: string, passphrase: string) => unwrap(api.POST('/api/setup', {body: {code, passphrase}}))

/** Setup from a snapshot and its passphrase then, or from a recovery kit's network and a new one. */
export const restore = (body: Schemas['Restore']) => unwrap(api.POST('/api/restore', {body}))

export const unlock = (passphrase: string) => unwrap(api.POST('/api/unlock', {body: {passphrase}}))

/** The service exits once it has answered: its supervisor starts it again, locked. */
export const lock = () => unwrap(api.POST('/api/lock'))

/** A new passphrase; the service then exits as Lock does, every session with it. */
export const changePassphrase = (current: string, passphrase: string) =>
    unwrap(api.POST('/api/passphrase', {body: {current, passphrase}}))

/** The app shell's "the service is going": it shows the locked screen in place of every page. */
export const Locking = createContext<() => void>(() => {})
