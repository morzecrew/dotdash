import {
    Alert,
    AlertDescription,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Field,
    FieldHint,
    InfoTip,
    Input,
    Label,
    toast,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {PlugZap} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {OutcomeLine} from '@/features/backups/BackupsSettings'
import {en} from '@/shared/i18n/en'
import {CredentialField} from '@/shared/ui/CredentialField'
import {FormError} from '@/shared/ui/FormError'

import {alertsQuery, setAlerts, testAlerts} from './api'

const t = en.alerts

/** Settings → Alerts: a Telegram bot's token, write-only, and the chat its alerts go to. */
export function AlertsSettings() {
    const id = useId()
    const alerts = useSuspenseQuery(alertsQuery).data
    const [chat, setChat] = useState(alerts.chat ?? '')
    const [token, setToken] = useState('')
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const test = useMutation({mutationFn: testAlerts, onError: notifyError})
    const save = useMutation({
        mutationFn: (body: {chat: string | null; token?: string}) => stepUp(() => setAlerts(body)),
        onSuccess: (view) => {
            queryClient.setQueryData(alertsQuery.queryKey, view)
            setChat(view.chat ?? '')
            setToken('')
            test.reset()
            toast({title: view.token && view.chat ? t.on : t.off, tone: 'success'})
        },
    })
    return (
        <Card>
            <CardHeader>
                <CardTitle className='flex items-center gap-1.5'>
                    {t.title}
                    <InfoTip about={t.title}>{t.description}</InfoTip>
                </CardTitle>
                <CardDescription>{t.line}</CardDescription>
            </CardHeader>
            <CardContent>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        save.mutate({chat: chat.trim() || null, token: token.trim() || undefined})
                    }}
                >
                    <p className='text-xs text-(--mz-text-dim)'>{t.privacy}</p>
                    <CredentialField
                        label={t.token}
                        hint={t.tokenHint}
                        kept={alerts.token}
                        keptHint={t.tokenKept}
                        value={token}
                        onChange={setToken}
                        onDrop={() => save.mutate({chat: alerts.chat, token: ''})}
                        dropLabel={t.dropToken}
                    />
                    <Field>
                        <Label htmlFor={id}>{t.chat}</Label>
                        <Input
                            id={id}
                            className='font-mono text-xs'
                            value={chat}
                            placeholder='-1001234567890'
                            pattern='-?[0-9]{1,20}|@[A-Za-z][A-Za-z0-9_]{3,31}'
                            onChange={(e) => setChat(e.target.value)}
                        />
                        <FieldHint>{t.chatHint}</FieldHint>
                    </Field>
                    <FormError error={save.error} />
                    <div className='flex flex-wrap gap-2'>
                        <Button
                            type='submit'
                            loading={save.isPending}
                        >
                            {en.common.save}
                        </Button>
                        <Button
                            type='button'
                            variant='secondary'
                            disabled={!(alerts.token && alerts.chat)}
                            loading={test.isPending}
                            onClick={() => test.mutate()}
                        >
                            <PlugZap />
                            {en.start.test}
                        </Button>
                    </div>
                    {test.data && (
                        <Alert
                            tone={test.data.ok ? 'success' : 'warning'}
                            live
                        >
                            <AlertDescription>{test.data.said}</AlertDescription>
                        </Alert>
                    )}
                    <OutcomeLine
                        label={t.sent}
                        outcome={alerts.sent}
                    />
                    {alerts.failed && (
                        <OutcomeLine
                            label={t.failed}
                            outcome={alerts.failed}
                        />
                    )}
                </form>
            </CardContent>
        </Card>
    )
}
