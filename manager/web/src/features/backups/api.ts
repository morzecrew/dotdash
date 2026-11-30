import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Backups = Schemas['BackupsView']
export type RecoveryKit = Schemas['RecoveryKit']

export const backupsQuery = queryOptions({
    queryKey: ['backups'],
    queryFn: () => unwrap(api.GET('/api/backups')),
})

export const takeSnapshot = () => unwrap(api.POST('/api/backups'))

/** To recipient, to a new identity (generate), or with neither to the recipient set up before. */
export const makeKit = (body: {recipient?: string; generate?: boolean}) => unwrap(api.POST('/api/recovery-kit', {body}))
