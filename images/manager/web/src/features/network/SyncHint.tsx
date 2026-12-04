import {DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {Ellipsis, Lock, Trash2} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {errorText} from '@/shared/api/client'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {FormField} from '@/shared/ui/FormField'
import {MenuContent, MenuItem} from '@/shared/ui/Menu'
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
    const [account, setAccount] = useState('')
    const [replacing, setReplacing] = useState(false)
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const hint = useQuery(hintQuery).data
    const done = () => void queryClient.invalidateQueries({queryKey: hintQuery.queryKey})
    const save = useMutation({
        mutationFn: () => stepUp(() => setHint(account.trim())),
        onSuccess: (view) => {
            queryClient.setQueryData(hintQuery.queryKey, view)
            setAccount('')
            setReplacing(false)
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
    const kept = !!hint?.name && !replacing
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
                    {kept ? (
                        <FormField
                            row
                            label={t.account}
                            info={t.accountHint}
                        >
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
                                        aria-label={t.more}
                                    >
                                        <Ellipsis className='k-icon k-icon--sm' />
                                    </Button>
                                </DropdownMenuTrigger>
                                <MenuContent>
                                    <MenuItem
                                        icon={Trash2}
                                        danger
                                        onSelect={() => clear.mutate()}
                                    >
                                        {t.clear}
                                    </MenuItem>
                                </MenuContent>
                            </DropdownMenu>
                        </FormField>
                    ) : (
                        <form
                            className='st-block'
                            onSubmit={(e) => {
                                e.preventDefault()
                                save.mutate()
                            }}
                        >
                            <FormField
                                label={t.account}
                                info={t.accountHint}
                                htmlFor={`${id}-account`}
                                error={save.error && errorText(save.error)}
                            >
                                <textarea
                                    id={`${id}-account`}
                                    className='st-textarea'
                                    rows={3}
                                    value={account}
                                    spellCheck={false}
                                    autoComplete='off'
                                    placeholder='{"username": …, "password": …, "subdomain": …, "fulldomain": …, "server_url": …}'
                                    onChange={(e) => setAccount(e.target.value)}
                                />
                            </FormField>
                            <div className='flex gap-2'>
                                <Button
                                    type='submit'
                                    variant='secondary'
                                    size='sm'
                                    disabled={!account.trim()}
                                    loading={save.isPending}
                                >
                                    {t.save}
                                </Button>
                                {replacing && (
                                    <Button
                                        variant='ghost'
                                        size='sm'
                                        onClick={() => setReplacing(false)}
                                    >
                                        {en.common.cancel}
                                    </Button>
                                )}
                            </div>
                        </form>
                    )}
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
