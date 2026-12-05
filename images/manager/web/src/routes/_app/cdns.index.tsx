import {createFileRoute} from '@tanstack/react-router'

import {cdnsQuery} from '@/features/cdns/api'
import {CdnsPage} from '@/features/cdns/CdnsPage'

export const Route = createFileRoute('/_app/cdns/')({
    loader: ({context: {queryClient}}) => queryClient.ensureQueryData(cdnsQuery),
    component: CdnsPage,
})
