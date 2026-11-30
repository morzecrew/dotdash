import {Tabs, TabsContent, TabsList, TabsTrigger} from '@morze/ui'
import {useQueryClient} from '@tanstack/react-query'
import {getRouteApi, Link, useNavigate} from '@tanstack/react-router'

import {en} from '@/shared/i18n/en'
import {AuthCard} from '@/shared/ui/AuthCard'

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
            <Tabs
                value={way}
                onValueChange={(value) =>
                    void navigate({to: '/sign-in', search: {with: value as typeof way}, replace: true})
                }
            >
                <TabsList className='w-full'>
                    <TabsTrigger value='passkey'>{en.signIn.passkey}</TabsTrigger>
                    <TabsTrigger value='totp'>{en.signIn.totp}</TabsTrigger>
                    <TabsTrigger value='code'>{en.signIn.recoveryCode}</TabsTrigger>
                </TabsList>
                <TabsContent
                    value='passkey'
                    className='pt-4'
                >
                    <PasskeySignIn onDone={done} />
                </TabsContent>
                <TabsContent
                    value='totp'
                    className='pt-4'
                >
                    <TotpSignIn onDone={done} />
                </TabsContent>
                <TabsContent
                    value='code'
                    className='pt-4'
                >
                    <RecoveryCodeSignIn onDone={done} />
                </TabsContent>
            </Tabs>
        </AuthCard>
    )
}
