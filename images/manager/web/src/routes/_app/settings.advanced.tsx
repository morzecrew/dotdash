import {createFileRoute} from '@tanstack/react-router'

import {networkQuery} from '@/features/network/api'
import {AdvancedSettings} from '@/features/network/NetworkSettings'
import {SyncHint} from '@/features/network/SyncHint'

export const Route = createFileRoute('/_app/settings/advanced')({
    loader: ({context: {queryClient}}) => queryClient.ensureQueryData(networkQuery),
    component: () => (
        <div className='flex flex-col gap-6'>
            <AdvancedSettings />
            <SyncHint />
        </div>
    ),
})
