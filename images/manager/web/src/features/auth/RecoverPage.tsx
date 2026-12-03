import {Alert, AlertDescription, Button} from '@morze/ui'
import {useMutation, useQueryClient} from '@tanstack/react-query'
import {Link, useNavigate} from '@tanstack/react-router'
import {ScrollText} from 'lucide-react'

import {en} from '@/shared/i18n/en'
import {AuthCard} from '@/shared/ui/AuthCard'
import {FormError} from '@/shared/ui/FormError'

import {finishRecovery, startRecovery} from './api'
import {CodeForm} from './SignInForms'

/** Lost every factor: a code printed to the service log, and the passphrase, reset the login. */
export function RecoverPage() {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const start = useMutation({mutationFn: startRecovery})
    return (
        <AuthCard
            title={en.recovery.title}
            description={en.recovery.description}
            aside={
                <Link
                    to='/sign-in'
                    className='underline-offset-4 hover:underline'
                >
                    {en.recovery.back}
                </Link>
            }
        >
            {start.isSuccess ? (
                <>
                    <Alert tone='info'>
                        <AlertDescription>{en.recovery.started}</AlertDescription>
                    </Alert>
                    <CodeForm
                        label={en.recovery.code}
                        submit={en.recovery.submit}
                        send={finishRecovery}
                        onDone={async () => {
                            // Signed in with no factor: enrolment follows.
                            await queryClient.invalidateQueries({queryKey: ['auth']})
                            await navigate({to: '/setup'})
                        }}
                    />
                </>
            ) : (
                <>
                    <FormError error={start.error} />
                    <Button
                        variant='secondary'
                        loading={start.isPending}
                        onClick={() => start.mutate()}
                    >
                        <ScrollText />
                        {en.recovery.start}
                    </Button>
                </>
            )}
        </AuthCard>
    )
}
