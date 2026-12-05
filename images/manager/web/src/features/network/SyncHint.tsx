import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {FormField} from '@/shared/ui/FormField'
import {SecretField} from '@/shared/ui/SecretField'
import {toast} from '@/shared/ui/Toast'

import {clearHint, hintQuery, setHint, setResolver, testHint} from './api'

const t = en.hint

/**
 * The sync hint: an acme-dns registration whose TXT the manager changes after each publish, so machines that read it
 * fetch within a minute and otherwise leave the bucket alone. Its credential is pasted once and never shown again;
 * each part saves at once.
 */
export function SyncHint() {
    const id = useId()
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const hint = useQuery(hintQuery).data
    const done = () => void queryClient.invalidateQueries({queryKey: hintQuery.queryKey})
    const save = useMutation({
        mutationFn: (account: string) => stepUp(() => setHint(account.trim())),
        onSuccess: (view) => {
            queryClient.setQueryData(hintQuery.queryKey, view)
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
        onError: notifyError,
    })
    const commitResolver = () => {
        if (typed !== null && resolver.trim() !== (hint?.resolver ?? '')) saveResolver.mutate()
    }
    return (
        <>
            <h3 className='st-sub'>
                {t.title} <span>{t.line}</span>
            </h3>
            <Card>
                <div className='k-card__body st-rows'>
                    {hint?.name && (
                        <FormField
                            row
                            label={t.name}
                            info={t.description}
                            line={
                                last ? (
                                    <span className={last.ok ? undefined : 'k-status--warn'}>
                                        {t.lastLine(ago(last.at), last.said)}
                                    </span>
                                ) : (
                                    t.never
                                )
                            }
                        >
                            <Code value={hint.name} />
                            <Button
                                variant='ghost'
                                size='sm'
                                loading={test.isPending}
                                onClick={() => test.mutate()}
                            >
                                {t.test}
                            </Button>
                        </FormField>
                    )}
                    <SecretField
                        multiline
                        label={t.account}
                        hint={t.accountHint}
                        placeholder='{"username": …, "password": …, "subdomain": …, "fulldomain": …, "server_url": …}'
                        kept={!!hint?.name}
                        onSave={(account) => save.mutateAsync(account)}
                        onDrop={() => clear.mutate()}
                        dropLabel={t.clear}
                    />
                    {hint?.name && (
                        <FormField
                            row
                            label={t.resolver}
                            info={t.resolverHint}
                            htmlFor={`${id}-resolver`}
                        >
                            <input
                                id={`${id}-resolver`}
                                className='k-input w-70'
                                value={resolver}
                                spellCheck={false}
                                autoComplete='off'
                                placeholder={t.resolverPlaceholder}
                                pattern='https://[A-Za-z0-9.\-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~/\-]*)?'
                                onChange={(e) => setTyped(e.target.value)}
                                onBlur={commitResolver}
                                onKeyDown={(e) => e.key === 'Enter' && commitResolver()}
                            />
                        </FormField>
                    )}
                </div>
            </Card>
        </>
    )
}
