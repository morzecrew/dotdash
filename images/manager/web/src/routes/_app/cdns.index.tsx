import {createFileRoute} from '@tanstack/react-router'

import {cdnsQuery} from '@/features/cdns/api'
import {CdnsPage, readSearch} from '@/features/cdns/CdnsPage'

export const Route = createFileRoute('/_app/cdns/')({
    validateSearch: readSearch,
    loader: ({context: {queryClient}}) => queryClient.ensureQueryData(cdnsQuery),
    component: CdnsPage,
})
