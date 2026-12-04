import {useQueryClient} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {CircleAlert} from 'lucide-react'
import {useEffect, useState} from 'react'

import {en} from '@/shared/i18n/en'
import {AuthCard} from '@/shared/ui/AuthCard'
import {Code} from '@/shared/ui/Code'

import {statusQuery, type Status} from './api'

const EVERY = 1500
/** How long its supervisor may take before the page says to start it by hand. */
const PATIENCE = 30_000

/** After Lock: the service exits, and this waits for it to answer again, locked, then goes to Unlock. */
export function LockedScreen() {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const [gone, setGone] = useState(false)

    useEffect(() => {
        const since = Date.now()
        const timer = setInterval(async () => {
            setGone(Date.now() - since > PATIENCE)
            // The plain fetch: no refresh and no redirect while the service is away.
            const status: Status | null = await fetch('/api/status', {signal: AbortSignal.timeout(EVERY)})
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null)
            if (status?.state !== 'locked') return
            clearInterval(timer)
            queryClient.clear()
            queryClient.setQueryData(statusQuery.queryKey, status)
            void navigate({to: '/unlock'})
        }, EVERY)
        return () => clearInterval(timer)
    }, [navigate, queryClient])

    return (
        <AuthCard
            title={en.locked.title}
            description={en.locked.description}
        >
            {gone ? (
                <>
                    <p className='k-callout'>
                        <CircleAlert className='k-icon' />
                        <span>{en.locked.gone}</span>
                    </p>
                    <Code
                        block
                        value={en.locked.serve}
                    />
                </>
            ) : (
                <p className='lk-wait'>
                    <span className='k-spin' />
                    {en.locked.waiting}
                </p>
            )}
        </AuthCard>
    )
}
