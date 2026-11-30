import {createFileRoute} from '@tanstack/react-router'

import {machinesQuery} from '@/features/machines/api'
import {MachinesPage} from '@/features/machines/MachinesPage'

export const Route = createFileRoute('/_app/machines/')({
    loader: ({context: {queryClient}}) => queryClient.ensureQueryData(machinesQuery),
    component: MachinesPage,
})
