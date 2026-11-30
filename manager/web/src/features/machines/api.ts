import {queryOptions} from '@tanstack/react-query'

import {api, unwrap, type Schemas} from '@/shared/api/client'

export type Machine = Schemas['MachineView']

/** The observe loop reads every 10 minutes; a minute's polling shows a round soon after it lands. */
const POLL = 60_000

export const machinesQuery = queryOptions({
    queryKey: ['machines'],
    queryFn: () => unwrap(api.GET('/api/machines')),
    refetchInterval: POLL,
})

export const machineQuery = (name: string) =>
    queryOptions({
        queryKey: ['machines', name],
        queryFn: () => unwrap(api.GET('/api/machines/{name}', {params: {path: {name}}})),
        refetchInterval: POLL,
    })
