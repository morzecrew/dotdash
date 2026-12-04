import {DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {CircleHelp, Ellipsis, Lock, Send, Shield, Trash2, TriangleAlert} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {SaveBar, SettingsSection} from '@/features/settings/Section'
import {errorText} from '@/shared/api/client'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card} from '@/shared/ui/Card'
import {FormField} from '@/shared/ui/FormField'
import {MenuContent, MenuItem} from '@/shared/ui/Menu'
import {StatusText} from '@/shared/ui/StatusText'
import {Hint} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'

import {alertsQuery, setAlerts, testAlerts} from './api'

const t = en.alerts
const CHAT = '-?[0-9]{1,20}|@[A-Za-z][A-Za-z0-9_]{3,31}'

/** Settings › Alerts: a Telegram bot's token, write-only, and the chat its alerts go to; the last send as proof. */
export function AlertsSettings() {
    const id = useId()
    const alerts = useSuspenseQuery(alertsQuery).data
    const [chat, setChat] = useState(alerts.chat ?? '')
    const [token, setToken] = useState('')
    const [replacing, setReplacing] = useState(false)
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const test = useMutation({
        mutationFn: testAlerts,
        onSuccess: () => queryClient.invalidateQueries({queryKey: alertsQuery.queryKey}),
        onError: notifyError,
    })
    const save = useMutation({
        mutationFn: (body: {chat: string | null; token?: string}) => stepUp(() => setAlerts(body)),
        onSuccess: (view) => {
            queryClient.setQueryData(alertsQuery.queryKey, view)
            setChat(view.chat ?? '')
            setToken('')
            setReplacing(false)
            test.reset()
            toast({title: view.token && view.chat ? t.on : t.off, tone: 'success'})
        },
    })
    const on = alerts.token && !!alerts.chat
    const changes = [token.trim() !== '', chat.trim() !== (alerts.chat ?? '')].filter(Boolean).length
    const failed = alerts.failed && (!alerts.sent || alerts.failed.at > alerts.sent.at) ? alerts.failed : null
    const discard = () => {
        setChat(alerts.chat ?? '')
        setToken('')
        setReplacing(false)
    }
    return (
        <SettingsSection
            title={t.title}
            line={t.line}
            applies={
                <>
                    {t.applies} <b>{en.network.whenSavedWord}</b>.
                </>
            }
        >
            <form
                className='contents'
                onSubmit={(e) => {
                    e.preventDefault()
                    save.mutate({chat: chat.trim() || null, token: token.trim() || undefined})
                }}
            >
                <Card
                    title={
                        <span className='inline-flex items-center gap-2'>
                            {t.telegram}
                            <Hint content={t.description}>
                                <button
                                    type='button'
                                    className='k-info'
                                    aria-label={t.whatItSends}
                                >
                                    <CircleHelp className='k-icon' />
                                </button>
                            </Hint>
                        </span>
                    }
                    actions={
                        failed ? (
                            <StatusText
                                tone='warn'
                                icon={TriangleAlert}
                                className='ov-state'
                            >
                                {t.notDelivered}
                            </StatusText>
                        ) : (
                            <span className='ov-state'>{on ? en.network.on : en.network.off}</span>
                        )
                    }
                    foot={
                        (alerts.token || alerts.sent || failed) && (
                            <>
                                {failed ? (
                                    <span className='k-status--warn'>{t.failedLine(ago(failed.at), failed.said)}</span>
                                ) : alerts.sent ? (
                                    <span>{t.sentLine(ago(alerts.sent.at), alerts.sent.said)}</span>
                                ) : (
                                    <span>{t.neverSent}</span>
                                )}
                                <Button
                                    size='sm'
                                    className='ml-auto'
                                    disabled={!on}
                                    loading={test.isPending}
                                    onClick={() => test.mutate()}
                                >
                                    <Send className='k-icon k-icon--sm' />
                                    {t.sendTest}
                                </Button>
                            </>
                        )
                    }
                >
                    <div className='k-card__body st-rows'>
                        <FormField
                            row
                            label={t.token}
                            info={t.tokenHint}
                            htmlFor={alerts.token && !replacing ? undefined : `${id}-token`}
                            changed={token.trim() !== ''}
                        >
                            {alerts.token && !replacing ? (
                                <>
                                    <span className='st-kept'>
                                        <Lock className='k-icon' />
                                        {t.kept}
                                    </span>
                                    <Button
                                        variant='ghost'
                                        size='sm'
                                        onClick={() => setReplacing(true)}
                                    >
                                        {t.replace}
                                    </Button>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                variant='ghost'
                                                size='sm'
                                                icon
                                                aria-label={t.moreToken}
                                            >
                                                <Ellipsis className='k-icon k-icon--sm' />
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <MenuContent>
                                            <MenuItem
                                                icon={Trash2}
                                                danger
                                                onSelect={() => save.mutate({chat: alerts.chat, token: ''})}
                                            >
                                                {t.dropToken}
                                            </MenuItem>
                                        </MenuContent>
                                    </DropdownMenu>
                                </>
                            ) : (
                                <input
                                    id={`${id}-token`}
                                    className='k-input w-60'
                                    type='password'
                                    autoComplete='off'
                                    placeholder='123456:ABC…'
                                    value={token}
                                    onChange={(e) => setToken(e.target.value)}
                                />
                            )}
                        </FormField>
                        <FormField
                            row
                            label={t.chat}
                            info={t.chatHint}
                            htmlFor={`${id}-chat`}
                            changed={chat.trim() !== (alerts.chat ?? '')}
                        >
                            <input
                                id={`${id}-chat`}
                                className='k-input w-60 font-mono text-[13px]'
                                value={chat}
                                placeholder={t.chatPlaceholder}
                                pattern={CHAT}
                                onChange={(e) => setChat(e.target.value)}
                            />
                        </FormField>
                    </div>
                </Card>
                {changes > 0 && (
                    <SaveBar
                        count={changes}
                        says={en.network.whenSaved}
                        error={save.error && errorText(save.error)}
                        saving={save.isPending}
                        onDiscard={discard}
                    />
                )}
            </form>
            <p className='st-pointer'>
                <Shield className='k-icon' />
                <span>{t.privacy}</span>
            </p>
        </SettingsSection>
    )
}
