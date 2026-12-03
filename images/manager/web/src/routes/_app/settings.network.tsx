import {createFileRoute} from '@tanstack/react-router'

import {networkQuery} from '@/features/network/api'
import {NetworkSettings} from '@/features/network/NetworkSettings'
import {SyncHint} from '@/features/network/SyncHint'

export const Route = createFileRoute('/_app/settings/network')({
    loader: ({context: {queryClient}}) => queryClient.ensureQueryData(networkQuery),
    component: () => (
        <div className='flex flex-col gap-6'>
            <NetworkSettings />
            <SyncHint />
        </div>
    ),
})
