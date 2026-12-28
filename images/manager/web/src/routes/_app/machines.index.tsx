import {createFileRoute} from '@tanstack/react-router'

import {machinesQuery} from '@/features/machines/api'
import {MachinesPage, readSearch} from '@/features/machines/MachinesPage'

export const Route = createFileRoute('/_app/machines/')({
    validateSearch: readSearch,
    loader: ({context: {queryClient}}) => queryClient.query({...machinesQuery, staleTime: 'static'}),
    component: MachinesPage,
})
