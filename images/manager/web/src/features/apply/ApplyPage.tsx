import {
    Alert,
    AlertDescription,
    AlertTitle,
    Button,
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
    InfoTip,
    PageHeader,
    toast,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    Bird,
    ChevronRight,
    CircleAlert,
    CircleCheck,
    Clock,
    KeyRound,
    Laptop,
    Package,
    RadioTower,
    RefreshCw,
    Send,
    Server,
    SlidersHorizontal,
    Undo2,
} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {notifyError, StepUpCancelled, useStepUp} from '@/features/auth/StepUp'
import {draftChanged, networkQuery} from '@/features/network/api'
import {errorText, isCode} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Confirm} from '@/shared/ui/Confirm'
import {StatusText, type StatusTone} from '@/shared/ui/status'

import {applyQuery, discardDraft, observeNow, publish, type MachineChanges, type Preview} from './api'
import {Deployments, Rollout} from './Deployments'
import {preflight, type Check} from './preflight'

const t = en.apply

const STATE_TONE: Record<MachineChanges['state'], StatusTone> = {
    first: 'info',
    changed: 'info',
    unchanged: 'idle',
    waiting: 'warn',
    'not joined': 'idle',
    removed: 'bad',
}
const SENDS = new Set<MachineChanges['state']>(['first', 'changed'])
/** What Apply shows a card for: a document to send, one waiting for facts, a machine leaving. The rest is one line. */
const SHOWN = new Set<MachineChanges['state']>(['first', 'changed', 'waiting', 'removed'])
const KIND_ICON: Record<string, ReactNode> = {
    server: <Server />,
    relay: <RadioTower />,
    canary: <Bird />,
    client: <Laptop />,
}
const SECTION_ICON: Record<string, ReactNode> = {
    parameters: <SlidersHorizontal />,
    secrets: <KeyRound />,
    release: <Package />,
}
const SIGN = {added: '+', removed: '−', changed: '~'} as const
const SIGN_TEXT = {
    added: 'text-(--mz-success-text)',
    removed: 'text-(--mz-danger-text)',
    changed: 'text-(--mz-warning-text)',
} as const

/** An age recipient is 62 characters: its start and end tell one from another. */
const shortRecipient = (r: string) => (r.length > 20 ? `${r.slice(0, 10)}…${r.slice(-6)}` : r)

export function ApplyPage() {
    const preview = useSuspenseQuery(applyQuery).data
    const network = useSuspenseQuery(networkQuery).data
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const [failure, setFailure] = useState<string | null>(null)
    const [needsKit, setNeedsKit] = useState(false)

    const send = preview.machines.filter((m) => SENDS.has(m.state))
    const changes = send.reduce((n, m) => n + (m.changes?.length ?? 0), 0)
    const canPublish = preview.blocked.length === 0 && (preview.edited || send.length > 0)

    const doPublish = useMutation({
        mutationFn: () => stepUp(() => publish(preview.revision, preview.digest)),
        onMutate: () => setFailure(null),
        onSuccess: async (result) => {
            toast({title: result.sent.length ? t.published : t.noMachinesSent})
            await Promise.all([
                draftChanged(queryClient),
                queryClient.invalidateQueries({queryKey: ['deployments']}),
                queryClient.invalidateQueries({queryKey: ['machines']}),
                queryClient.invalidateQueries({queryKey: ['topology']}),
                queryClient.invalidateQueries({queryKey: ['backups']}),
            ])
        },
        onError: async (error) => {
            if (error instanceof StepUpCancelled) return
            setFailure(errorText(error))
            if (isCode(error, 'manager.recovery_kit')) setNeedsKit(true)
            // Publish sends only what was previewed, and waits for a machine taken over: show the diff as it is now.
            if (isCode(error, 'manager.stale') || isCode(error, 'manager.waiting')) await draftChanged(queryClient)
        },
    })
    const discard = useMutation({
        mutationFn: discardDraft,
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: t.discarded})
        },
        onError: notifyError,
    })
    const refresh = useMutation({
        mutationFn: observeNow,
        onSuccess: async () => {
            await queryClient.invalidateQueries()
            toast({title: t.refreshed})
        },
        onError: notifyError,
    })

    const headline = send.length
        ? changes
            ? t.changesOn(changes, send.length)
            : t.documents(send.length)
        : preview.edited
          ? t.edited
          : t.live

    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
            />
            <Rollout />

            <Card>
                <CardContent className='flex flex-wrap items-center gap-x-4 gap-y-3'>
                    <div className='mr-auto flex min-w-0 flex-col gap-0.5'>
                        <span className='text-base font-semibold'>{headline}</span>
                        <span className='text-xs text-(--mz-text-dim)'>
                            {t.revision(preview.revision)}
                            {preview.edited && ` · ${t.editedShort}`}
                        </span>
                    </div>
                    <Button
                        variant='ghost'
                        loading={refresh.isPending}
                        onClick={() => refresh.mutate()}
                    >
                        <RefreshCw />
                        {t.refresh}
                    </Button>
                    {preview.edited && (
                        <Confirm
                            title={t.discardTitle}
                            description={t.discardDescription}
                            action={t.discard}
                            onConfirm={() => discard.mutate()}
                            trigger={
                                <Button variant='secondary'>
                                    <Undo2 />
                                    {t.discard}
                                </Button>
                            }
                        />
                    )}
                    <Confirm
                        title={t.publishTitle(send.length)}
                        description={t.publishDescription}
                        action={t.publish}
                        tone='primary'
                        onConfirm={() => doPublish.mutate()}
                        trigger={
                            <Button
                                disabled={!canPublish}
                                loading={doPublish.isPending}
                            >
                                <Send />
                                {canPublish || preview.blocked.length ? t.publish : t.nothing}
                            </Button>
                        }
                    />
                </CardContent>
            </Card>

            {failure && (
                <Alert
                    tone='danger'
                    role='alert'
                >
                    <AlertTitle>{t.failed}</AlertTitle>
                    <AlertDescription>{failure}</AlertDescription>
                </Alert>
            )}

            {(preview.edited || send.length > 0 || preview.blocked.length > 0 || preview.waiting.length > 0) && (
                <Preflight
                    preview={preview}
                    recovery={needsKit ? null : (network.recovery ?? null)}
                />
            )}

            <Changes machines={preview.machines} />
            <Deployments />
        </div>
    )
}

const CHECK_ICON: Record<Check, ReactNode> = {
    done: <CircleCheck className='size-4 shrink-0 text-(--mz-success-text)' />,
    todo: <CircleAlert className='size-4 shrink-0 text-(--mz-danger-text)' />,
    waiting: <Clock className='size-4 shrink-0 text-(--mz-warning-text)' />,
}

/**
 * What Publish needs before it goes, as a checklist rather than a stack of alerts: the authority that signs, the
 * recovery kit, each machine's facts, the canaries' verdicts that go out with it. Any reason the service gives that
 * none of these covers shows as a line of its own.
 */
function Preflight({preview, recovery}: {preview: Preview; recovery: string | null}) {
    const p = preflight(preview.blocked, preview.machines, recovery)
    const {waiting, verdicts} = preview
    return (
        <Card
            role='region'
            aria-labelledby='before'
        >
            <CardHeader>
                <CardTitle
                    id='before'
                    role='heading'
                    aria-level={2}
                >
                    {t.before}
                </CardTitle>
            </CardHeader>
            <CardContent className='flex flex-col gap-3'>
                <ul className='grid gap-x-6 gap-y-3 md:grid-cols-2'>
                    <CheckRow
                        state={p.authority}
                        title={t.authority.title}
                        line={p.authority === 'done' ? t.authority.done : t.authority.todo}
                        hint={t.authority.hint}
                        action={
                            p.authority === 'todo' && (
                                <Link
                                    to='/start'
                                    className='text-(--mz-primary-text) hover:underline'
                                >
                                    {t.authority.action}
                                </Link>
                            )
                        }
                    />
                    <CheckRow
                        state={p.kit}
                        title={t.kit.title}
                        line={p.kit === 'done' && recovery ? t.kit.done(shortRecipient(recovery)) : t.kit.todo}
                        hint={t.kit.hint}
                        action={
                            p.kit === 'todo' && (
                                <Link
                                    to='/settings/backups'
                                    className='text-(--mz-primary-text) hover:underline'
                                >
                                    {t.kit.action}
                                </Link>
                            )
                        }
                    />
                    <CheckRow
                        state={p.facts}
                        title={t.facts.title}
                        line={
                            p.takenOver.length
                                ? t.facts.blocked(p.takenOver.join(', '))
                                : p.waiting.length
                                  ? t.facts.waiting(p.waiting.join(', '))
                                  : t.facts.done
                        }
                        hint={
                            <>
                                {t.facts.hint}
                                {waiting.length > 0 && (
                                    <ul className='mt-1.5 list-disc pl-4'>
                                        {waiting.map((w) => (
                                            <li key={w}>{w}</li>
                                        ))}
                                    </ul>
                                )}
                            </>
                        }
                    />
                    {verdicts.length > 0 && (
                        <CheckRow
                            state='waiting'
                            title={`${t.verdicts.title} · ${verdicts.length}`}
                            line={t.verdicts.line}
                        />
                    )}
                    {p.other.length > 0 && (
                        <CheckRow
                            state='todo'
                            title={t.blocked}
                            line={p.other.join('; ')}
                        />
                    )}
                </ul>
                {verdicts.length > 0 && (
                    <ul
                        aria-label={t.verdicts.title}
                        className='flex flex-col divide-y divide-(--mz-border) rounded-lg bg-(--mz-well) px-3 text-sm'
                    >
                        {verdicts.map((v) => (
                            <li
                                key={v}
                                className='py-2'
                            >
                                {v}
                            </li>
                        ))}
                    </ul>
                )}
            </CardContent>
        </Card>
    )
}

function CheckRow({
    state,
    title,
    line,
    hint,
    action,
}: {
    state: Check
    title: string
    line: string
    hint?: ReactNode
    action?: ReactNode
}) {
    return (
        <li className='flex items-start gap-3'>
            <span className='pt-0.5'>{CHECK_ICON[state]}</span>
            <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                <span className='flex items-center gap-1.5 text-sm font-medium'>
                    {title}
                    {hint && (
                        <InfoTip
                            size='sm'
                            about={title}
                        >
                            {hint}
                        </InfoTip>
                    )}
                </span>
                <span className='text-xs text-(--mz-text-dim)'>{line}</span>
            </span>
            {action && <span className='text-sm'>{action}</span>}
        </li>
    )
}

/** Each machine whose document changes, folded to its counts; the first one open, and every one with Expand all. */
function Changes({machines}: {machines: MachineChanges[]}) {
    const shown = machines.filter((m) => SHOWN.has(m.state))
    const quiet = machines.filter((m) => !SHOWN.has(m.state))
    const withChanges = shown.filter((m) => m.changes?.length)
    const [open, setOpen] = useState(() => new Set(withChanges.slice(0, 1).map((m) => m.name)))
    const all = withChanges.length > 0 && withChanges.every((m) => open.has(m.name))
    const toggle = (name: string, value: boolean) =>
        setOpen((now) => {
            const next = new Set(now)
            if (value) next.add(name)
            else next.delete(name)
            return next
        })
    if (machines.length === 0) return <p className='text-sm text-(--mz-text-dim)'>{t.none}</p>
    return (
        <section
            aria-labelledby='changes'
            className='flex flex-col gap-3'
        >
            <div className='flex items-center gap-3'>
                <h2
                    id='changes'
                    className='mr-auto text-base font-semibold'
                >
                    {t.changes}
                </h2>
                {withChanges.length > 1 && (
                    <Button
                        variant='ghost'
                        size='sm'
                        onClick={() => setOpen(all ? new Set() : new Set(withChanges.map((m) => m.name)))}
                    >
                        {all ? t.collapseAll : t.expandAll}
                    </Button>
                )}
            </div>
            {shown.map((m) => (
                <MachineCard
                    key={m.name}
                    machine={m}
                    open={open.has(m.name)}
                    onOpenChange={(value) => toggle(m.name, value)}
                />
            ))}
            {quiet.length > 0 && <Quiet machines={quiet} />}
        </section>
    )
}

function MachineCard({
    machine: m,
    open,
    onOpenChange,
}: {
    machine: MachineChanges
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    const rows = m.changes ?? []
    const count = (kind: string) => rows.filter((c) => c.kind === kind).length
    const [added, removed, changed] = [count('added'), count('removed'), count('changed')]
    const head = (
        <>
            <span className='size-4 shrink-0 text-(--mz-text-dim) [&_svg]:size-4'>
                {KIND_ICON[m.kind] ?? <Server />}
            </span>
            <span className='font-medium'>{m.name}</span>
            <span className='text-xs text-(--mz-text-dim)'>{en.forms.kinds[m.kind] ?? m.kind}</span>
            {rows.length > 0 && (
                <span
                    aria-label={t.counts(added, removed, changed)}
                    className='flex gap-2 font-mono text-xs'
                >
                    {added > 0 && <span className={SIGN_TEXT.added}>+{added}</span>}
                    {removed > 0 && <span className={SIGN_TEXT.removed}>−{removed}</span>}
                    {changed > 0 && <span className={SIGN_TEXT.changed}>~{changed}</span>}
                </span>
            )}
            <StatusText
                tone={STATE_TONE[m.state]}
                className='text-xs'
            >
                {t.states[m.state]}
            </StatusText>
            {m.against && (
                <span className='ml-auto flex items-center gap-1.5 text-xs text-(--mz-text-dim)'>
                    {t.against[m.against]}
                    {m.digest && <code className='font-mono'>{m.digest.slice(0, 8)}</code>}
                </span>
            )}
        </>
    )
    const headClass = 'flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left text-sm'
    return (
        <Card className='gap-0 p-0'>
            {rows.length === 0 ? (
                <div className={headClass}>{head}</div>
            ) : (
                <Collapsible
                    open={open}
                    onOpenChange={onOpenChange}
                >
                    <CollapsibleTrigger className={`group rounded-[inherit] hover:bg-(--mz-row-hover) ${headClass}`}>
                        <ChevronRight className='size-3.5 shrink-0 text-(--mz-text-dim) transition-transform group-data-[state=open]:rotate-90' />
                        {head}
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                        <ul className='flex flex-col divide-y divide-(--mz-border) border-t border-(--mz-border)'>
                            {rows.map((c, i) => (
                                <li
                                    key={i}
                                    className='grid grid-cols-[1rem_1rem_minmax(8rem,14rem)_1fr] items-start gap-x-3 px-4 py-2 text-xs'
                                >
                                    <span className='pt-0.5 text-(--mz-text-dim) [&_svg]:size-3.5'>
                                        {SECTION_ICON[c.section]}
                                        <span className='sr-only'>{t.sections[c.section]}</span>
                                    </span>
                                    <span className={`font-mono font-semibold ${SIGN_TEXT[c.kind]}`}>
                                        {SIGN[c.kind]}
                                        <span className='sr-only'> {t.kinds[c.kind]}</span>
                                    </span>
                                    <span className='font-mono break-all'>
                                        {c.name}
                                        {c.item && <span className='text-(--mz-text-dim)'> {c.item}</span>}
                                    </span>
                                    <span className='flex flex-col gap-0.5'>
                                        <span className='font-mono break-all'>{c.summary}</span>
                                        {/* Why the manager's value replaces what a machine taken over held. */}
                                        {c.reason && (
                                            <span className='text-(--mz-text-dim)'>
                                                {t.why}: {c.reason}
                                            </span>
                                        )}
                                    </span>
                                </li>
                            ))}
                        </ul>
                        {m.against === 'reported' && (
                            <p className='border-t border-(--mz-border) px-4 py-2 text-xs text-(--mz-text-dim)'>
                                {t.reportedHint}
                            </p>
                        )}
                    </CollapsibleContent>
                </Collapsible>
            )}
        </Card>
    )
}

/** The machines with nothing to send, as one line that opens on their names: unchanged, not joined. */
function Quiet({machines}: {machines: MachineChanges[]}) {
    const states = [...new Set(machines.map((m) => m.state))]
    const counts = states.map((state) =>
        t.quietCount(machines.filter((m) => m.state === state).length, t.states[state] ?? state),
    )
    return (
        <Collapsible>
            <CollapsibleTrigger className='group flex w-fit items-center gap-2 rounded-md px-2 py-1.5 text-sm text-(--mz-text-dim) hover:bg-(--mz-row-hover)'>
                <ChevronRight className='size-3.5 transition-transform group-data-[state=open]:rotate-90' />
                {t.quiet(counts)}
            </CollapsibleTrigger>
            <CollapsibleContent className='flex flex-wrap gap-x-5 gap-y-2 px-2 pt-2 text-sm'>
                {machines.map((m) => (
                    <StatusText
                        key={m.name}
                        tone='idle'
                    >
                        {m.name}
                        <span className='text-(--mz-text-dim)'> · {t.states[m.state]}</span>
                    </StatusText>
                ))}
            </CollapsibleContent>
        </Collapsible>
    )
}
