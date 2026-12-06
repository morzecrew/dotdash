import {useQueryClient} from '@tanstack/react-query'
import {getRouteApi, Link, useNavigate} from '@tanstack/react-router'

import {en} from '@/shared/i18n/en'
import {AuthCard} from '@/shared/ui/AuthCard'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'

import {PasskeySignIn, RecoveryCodeSignIn, TotpSignIn} from './SignInForms'

const route = getRouteApi('/sign-in')

export function SignInPage() {
    const way = route.useSearch().with ?? 'passkey'
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const done = async () => {
        await queryClient.invalidateQueries({queryKey: ['auth']})
        await navigate({to: '/'})
    }
    return (
        <AuthCard
            title={en.signIn.title}
            description={en.signIn.description}
            aside={
                <Link
                    to='/recover'
                    className='underline-offset-4 hover:underline'
                >
                    {en.signIn.lostAccess}
                </Link>
            }
        >
            <SegmentedControl
                aria-label={en.signIn.title}
                className='k-seg--full'
                value={way}
                onChange={(value) => void navigate({to: '/sign-in', search: {with: value}, replace: true})}
                options={[
                    {value: 'passkey', label: en.signIn.passkey},
                    {value: 'totp', label: en.signIn.totp},
                    {value: 'code', label: en.signIn.recoveryCode},
                ]}
            />
            {way === 'passkey' ? (
                <PasskeySignIn onDone={done} />
            ) : way === 'totp' ? (
                <TotpSignIn onDone={done} />
            ) : (
                <RecoveryCodeSignIn onDone={done} />
            )}
        </AuthCard>
    )
}
