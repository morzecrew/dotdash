import {createFileRoute} from '@tanstack/react-router'

import {cdnsQuery} from '@/features/cdns/api'
import {CdnPage} from '@/features/cdns/CdnPage'

export const Route = createFileRoute('/_app/cdns/$id')({
    loader: ({context: {queryClient}}) => queryClient.query({...cdnsQuery, staleTime: 'static'}),
    component: function Cdn() {
        return <CdnPage id={Route.useParams().id} />
    },
})
