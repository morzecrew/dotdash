import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Backups = Schemas['BackupsView']
export type RecoveryKit = Schemas['RecoveryKit']

export const backupsQuery = queryOptions({
    queryKey: ['backups'],
    queryFn: () => unwrap(api.GET('/api/backups')),
})

export const takeSnapshot = () => unwrap(api.POST('/api/backups'))

/** The bucket's and the mirror's newest snapshot, read back and opened. */
export const verifySnapshots = () => unwrap(api.POST('/api/backups/verify'))

/** To recipient, to a new identity (generate), or with neither to the recipient set up before. */
export const makeKit = (body: {recipient?: string; generate?: boolean}) => unwrap(api.POST('/api/recovery-kit', {body}))

/** The mirror and its credential: null clears both; credentials unset keeps it, "" drops it. */
export const setMirror = (body: {target: string | null; credentials?: string}) =>
    unwrap(api.PUT('/api/network/mirror', {body}))

export const testMirror = () => unwrap(api.POST('/api/network/mirror/test'))
