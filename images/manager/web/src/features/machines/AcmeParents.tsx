import {queryOptions, useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {Plus} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {api, unwrap, type Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card, Row, RowList} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {DialogFrame} from '@/shared/ui/Dialog'
import {FormError} from '@/shared/ui/FormError'
import {KeyValueList} from '@/shared/ui/KeyValueList'
import {StatusText} from '@/shared/ui/StatusText'
import {toast} from '@/shared/ui/Toast'

import {agoText} from './health'

const a = en.machines.overview.parents

type Parent = Schemas['ParentView']

export const parentsQuery = queryOptions({
    queryKey: ['acme-dns-parents'],
    queryFn: () => unwrap(api.GET('/api/acme-dns/parents')),
})

const register = (parent: string) =>
    unwrap(api.POST('/api/acme-dns/parents/{parent}/register', {params: {path: {parent}}}))
const paste = (parent: string, account: string) =>
    unwrap(api.PUT('/api/acme-dns/parents/{parent}', {params: {path: {parent}}, body: {account}}))

type Open = {kind: 'cname' | 'paste'; parent: Parent} | {kind: 'register'}

/**
 * The parents the wildcards of servers and relays under acme-dns cover, each with its machines and its registration:
 * none yet (Register through acme-dns, or paste one its machines hold), its CNAME still to add, or its machines getting
 * it. The manager resolves every CNAME each round, and sends the registration once it points there.
 */
export function AcmeParents() {
    const view = useQuery(parentsQuery).data
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const [open, setOpen] = useState<Open | null>(null)
    const done = (v: Schemas['AcmeDnsParents']) => queryClient.setQueryData(parentsQuery.queryKey, v)
    const now = useMutation({
        mutationFn: (parent: string) => stepUp(() => register(parent)),
        onSuccess: (v, parent) => {
            done(v)
            const p = v.parents.find((x) => x.parent === parent)
            if (p) setOpen({kind: 'cname', parent: p})
        },
        onError: notifyError,
    })
    if (!view) return null
    return (
        <>
            <Card
                title={a.title}
                meta={a.meta}
                actions={
                    view.registers && (
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={() => setOpen({kind: 'register'})}
                        >
                            <Plus className='k-icon k-icon--sm' />
                            {a.add}
                        </Button>
                    )
                }
            >
                <RowList>
                    {view.parents.length ? (
                        view.parents.map((p) => (
                            <Row
                                key={p.parent}
                                title={<span className='k-mono'>{p.parent}</span>}
                                meta={p.machines.length ? p.machines.join(', ') : a.noMachine}
                                end={
                                    <span className='flex items-center gap-2'>
                                        <State parent={p} />
                                        {!p.fulldomain && view.registers && (
                                            <Button
                                                size='sm'
                                                loading={now.isPending && now.variables === p.parent}
                                                onClick={() => now.mutate(p.parent)}
                                            >
                                                {a.register}
                                            </Button>
                                        )}
                                        {!p.fulldomain && (
                                            <Button
                                                variant='ghost'
                                                size='sm'
                                                onClick={() => setOpen({kind: 'paste', parent: p})}
                                            >
                                                {a.paste}
                                            </Button>
                                        )}
                                        {p.fulldomain && p.cname !== 'ok' && (
                                            <Button
                                                variant='ghost'
                                                size='sm'
                                                onClick={() => setOpen({kind: 'cname', parent: p})}
                                            >
                                                {a.cname}
                                            </Button>
                                        )}
                                    </span>
                                }
                            />
                        ))
                    ) : (
                        <div className='k-card__body k-dim'>{a.none}</div>
                    )}
                </RowList>
            </Card>
            {open?.kind === 'cname' && (
                <CnameDialog
                    parent={open.parent}
                    onClose={() => setOpen(null)}
                />
            )}
            {open?.kind === 'paste' && (
                <PasteDialog
                    parent={open.parent.parent}
                    onClose={() => setOpen(null)}
                    onDone={done}
                />
            )}
            {open?.kind === 'register' && (
                <RegisterDialog
                    onClose={() => setOpen(null)}
                    onDone={(v, parent) => {
                        done(v)
                        const p = v.parents.find((x) => x.parent === parent)
                        setOpen(p ? {kind: 'cname', parent: p} : null)
                    }}
                />
            )}
        </>
    )
}

/** Where a parent stands: no registration, its CNAME to add or changed since, or its machines getting it. */
function State({parent: p}: {parent: Parent}) {
    if (!p.fulldomain) return <span className='k-muted'>{a.unregistered}</span>
    if (p.cname === 'ok' || (!p.cname && p.verified_at))
        return <StatusText dot>{p.verified_at ? a.delivered(agoText(p.verified_at)) : a.pointed}</StatusText>
    return (
        <StatusText
            tone={p.verified_at ? 'bad' : 'warn'}
            icon
        >
            {p.verified_at ? a.lost(p.cname ?? '') : a.toAdd}
        </StatusText>
    )
}

function CnameDialog({parent: p, onClose}: {parent: Parent; onClose: () => void}) {
    return (
        <DialogFrame
            open
            size='lg'
            onOpenChange={(o) => !o && onClose()}
            title={a.cnameTitle(p.parent)}
            description={a.cnameDescription}
            note={p.cname && p.cname !== 'ok' ? a.found(p.cname) : undefined}
            footer={<Button onClick={onClose}>{en.kit.close}</Button>}
        >
            {/* Name and target apart, as a DNS host's form asks for them. */}
            <KeyValueList
                items={[
                    {label: a.name, value: <Code value={`_acme-challenge.${p.parent}`} />},
                    {label: a.type, value: 'CNAME'},
                    {label: a.target, value: <Code value={p.fulldomain ?? ''} />},
                ]}
            />
        </DialogFrame>
    )
}

function PasteDialog({
    parent,
    onClose,
    onDone,
}: {
    parent: string
    onClose: () => void
    onDone: (v: Schemas['AcmeDnsParents']) => void
}) {
    const id = useId()
    const stepUp = useStepUp()
    const [account, setAccount] = useState('')
    const save = useMutation({
        mutationFn: () => stepUp(() => paste(parent, account.trim())),
        onSuccess: (v) => {
            onDone(v)
            toast({title: a.saved(parent), tone: 'success'})
            onClose()
        },
    })
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            title={a.pasteTitle(parent)}
            description={a.pasteDescription}
            onSubmit={(e) => {
                e.preventDefault()
                save.mutate()
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        loading={save.isPending}
                        disabled={!account.trim()}
                    >
                        {en.common.save}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <div className='k-field'>
                    <label
                        className='k-label'
                        htmlFor={`${id}-account`}
                    >
                        {a.account}
                    </label>
                    <textarea
                        id={`${id}-account`}
                        className='st-textarea'
                        rows={4}
                        spellCheck={false}
                        autoComplete='off'
                        placeholder='{"username": …, "password": …, "subdomain": …, "server_url": …}'
                        value={account}
                        onChange={(e) => setAccount(e.target.value)}
                    />
                    <span className='k-hint'>{a.accountHint}</span>
                </div>
                <FormError error={save.error} />
            </div>
        </DialogFrame>
    )
}

function RegisterDialog({
    onClose,
    onDone,
}: {
    onClose: () => void
    onDone: (v: Schemas['AcmeDnsParents'], parent: string) => void
}) {
    const id = useId()
    const stepUp = useStepUp()
    const [parent, setParent] = useState('')
    const save = useMutation({
        mutationFn: () => stepUp(() => register(parent.trim().toLowerCase())),
        onSuccess: (v) => onDone(v, parent.trim().toLowerCase()),
    })
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            title={a.add}
            description={a.addDescription}
            onSubmit={(e) => {
                e.preventDefault()
                save.mutate()
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        loading={save.isPending}
                    >
                        {a.register}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <div className='k-field'>
                    <label
                        className='k-label'
                        htmlFor={`${id}-parent`}
                    >
                        {a.parent}
                    </label>
                    <input
                        id={`${id}-parent`}
                        className='k-input'
                        required
                        autoFocus
                        spellCheck={false}
                        pattern='([a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}'
                        placeholder='s.example.net'
                        value={parent}
                        onChange={(e) => setParent(e.target.value)}
                    />
                    <span className='k-hint'>{a.parentHint}</span>
                </div>
                <FormError error={save.error} />
            </div>
        </DialogFrame>
    )
}
