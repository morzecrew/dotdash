import {
    Badge,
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
    Textarea,
    toast,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {PlugZap, Trash2} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {FormError} from '@/shared/ui/FormError'

import {clearHint, hintQuery, setHint, setResolver, testHint} from './api'

const t = en.hint

/**
 * The sync hint: an acme-dns registration whose TXT the manager changes after each publish, so machines that read it
 * fetch within a minute and otherwise leave the bucket alone. Its credential is pasted once and never shown again.
 */
export function SyncHint() {
    const id = useId()
    const [account, setAccount] = useState('')
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const hint = useQuery(hintQuery).data
    const done = () => void queryClient.invalidateQueries({queryKey: hintQuery.queryKey})
    const save = useMutation({
        mutationFn: () => stepUp(() => setHint(account.trim())),
        onSuccess: (view) => {
            queryClient.setQueryData(hintQuery.queryKey, view)
            setAccount('')
            toast({title: t.saved, tone: 'success'})
        },
    })
    const clear = useMutation({mutationFn: clearHint, onSuccess: done, onError: notifyError})
    const test = useMutation({mutationFn: testHint, onSuccess: done, onError: notifyError})
    const last = test.data ?? hint?.last
    // What the operator typed, or null for the saved one.
    const [typed, setTyped] = useState<string | null>(null)
    const resolver = typed ?? hint?.resolver ?? ''
    const saveResolver = useMutation({
        mutationFn: () => setResolver(resolver.trim() || null),
        onSuccess: (view) => {
            queryClient.setQueryData(hintQuery.queryKey, view)
            setTyped(null)
            toast({title: t.resolverSaved, tone: 'success'})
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
            <CardContent className='flex flex-col gap-4'>
                {hint?.name && (
                    <div className='flex flex-col gap-1 text-sm'>
                        <span className='text-(--mz-text-dim)'>{t.name}</span>
                        <code className='font-mono text-xs break-all'>{hint.name}</code>
                        <div className='flex flex-wrap items-baseline gap-2'>
                            <span className='text-(--mz-text-dim)'>{t.last}</span>
                            {last ? (
                                <>
                                    <Badge
                                        variant='soft'
                                        tone={last.ok ? 'success' : 'warning'}
                                    >
                                        {ago(last.at)}
                                    </Badge>
                                    <span className={last.ok ? undefined : 'text-(--mz-warning-text)'}>
                                        {last.said}
                                    </span>
                                </>
                            ) : (
                                <span className='text-(--mz-text-dim)'>{t.never}</span>
                            )}
                        </div>
                    </div>
                )}
                <form
                    className='flex flex-col gap-3'
                    onSubmit={(e) => {
                        e.preventDefault()
                        save.mutate()
                    }}
                >
                    <Field>
                        <Label htmlFor={`${id}-account`}>{hint?.name ? t.replace : t.account}</Label>
                        <Textarea
                            id={`${id}-account`}
                            className='font-mono text-xs'
                            rows={3}
                            value={account}
                            spellCheck={false}
                            autoComplete='off'
                            placeholder='{"username": …, "password": …, "subdomain": …, "fulldomain": …, "server_url": …}'
                            onChange={(e) => setAccount(e.target.value)}
                        />
                        <FieldHint>{t.accountHint}</FieldHint>
                    </Field>
                    <FormError error={save.error} />
                    <div className='flex flex-wrap gap-2'>
                        <Button
                            type='submit'
                            disabled={!account.trim()}
                            loading={save.isPending}
                        >
                            {t.save}
                        </Button>
                        {hint?.name && (
                            <>
                                <Button
                                    type='button'
                                    variant='secondary'
                                    loading={test.isPending}
                                    onClick={() => test.mutate()}
                                >
                                    <PlugZap />
                                    {t.test}
                                </Button>
                                <Button
                                    type='button'
                                    variant='ghost'
                                    loading={clear.isPending}
                                    onClick={() => clear.mutate()}
                                >
                                    <Trash2 />
                                    {t.clear}
                                </Button>
                            </>
                        )}
                    </div>
                </form>
                {hint?.name && (
                    <form
                        className='flex flex-col gap-3'
                        onSubmit={(e) => {
                            e.preventDefault()
                            saveResolver.mutate()
                        }}
                    >
                        <Field>
                            <Label htmlFor={`${id}-resolver`}>{t.resolver}</Label>
                            <Input
                                id={`${id}-resolver`}
                                className='font-mono text-xs'
                                value={resolver}
                                spellCheck={false}
                                autoComplete='off'
                                placeholder='https://dns.example/dns-query'
                                pattern='https://[A-Za-z0-9.\-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~/\-]*)?'
                                onChange={(e) => setTyped(e.target.value)}
                            />
                            <FieldHint>{t.resolverHint}</FieldHint>
                        </Field>
                        <FormError error={saveResolver.error} />
                        <div>
                            <Button
                                type='submit'
                                variant='secondary'
                                disabled={resolver.trim() === (hint.resolver ?? '')}
                                loading={saveResolver.isPending}
                            >
                                {t.saveResolver}
                            </Button>
                        </div>
                    </form>
                )}
            </CardContent>
        </Card>
    )
}
