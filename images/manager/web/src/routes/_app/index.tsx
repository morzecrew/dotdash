import {createFileRoute, redirect} from '@tanstack/react-router'

import {published} from '@/features/firstrun/api'
import {machinesQuery} from '@/features/machines/api'

/** Getting started until the first Publish, then Machines. */
export const Route = createFileRoute('/_app/')({
    beforeLoad: async ({context: {queryClient}}) => {
        const machines = await queryClient.ensureQueryData(machinesQuery)
        throw redirect({to: published(machines) ? '/machines' : '/start'})
    },
})
