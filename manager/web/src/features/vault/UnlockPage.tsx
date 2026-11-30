import {Button} from '@morze/ui'
import {useMutation, useQueryClient} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {LockKeyholeOpen} from 'lucide-react'
import {useState} from 'react'

import {ApiError} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {AuthCard} from '@/shared/ui/AuthCard'
import {FormError} from '@/shared/ui/FormError'
import {PassphraseField} from '@/shared/ui/PassphraseField'

import {statusQuery, unlock} from './api'

export function UnlockPage() {
    const [passphrase, setPassphrase] = useState('')
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    const open = useMutation({
        mutationFn: () => unlock(passphrase),
        onSuccess: (status) => {
            queryClient.setQueryData(statusQuery.queryKey, status)
            void navigate({to: '/sign-in'})
        },
    })
    const wait = open.error instanceof ApiError ? open.error.retryAfter : null
    return (
        <AuthCard
            title={en.unlock.title}
            description={en.unlock.description}
        >
            <form
                className='flex flex-col gap-4'
                onSubmit={(e) => {
                    e.preventDefault()
                    open.mutate()
                }}
            >
                <PassphraseField
                    value={passphrase}
                    onChange={setPassphrase}
                    autoFocus
                />
                <FormError error={open.error} />
                {wait && <p className='text-sm text-(--mz-text-dim)'>{en.unlock.waitFor(Math.ceil(wait))}</p>}
                <Button
                    type='submit'
                    size='lg'
                    loading={open.isPending}
                >
                    <LockKeyholeOpen />
                    {en.unlock.submit}
                </Button>
            </form>
        </AuthCard>
    )
}
