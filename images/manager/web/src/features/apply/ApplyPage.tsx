import {
    Alert,
    AlertDescription,
    AlertTitle,
    Badge,
    Button,
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
    Spinner,
    PageHeader,
    Stat,
    StatGroup,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    toast,
    type Tone,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {ChevronDown, CircleAlert, CircleCheck, CircleX, KeyRound, RefreshCw, Send, Undo2} from 'lucide-react'
import {useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {machinesQuery, type Machine} from '@/features/machines/api'
import {pollsEvery} from '@/features/machines/health'
import {Command, SYNC_NOW} from '@/features/machines/Tickets'
import {draftChanged, networkQuery} from '@/features/network/api'
import {isCode} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Confirm} from '@/shared/ui/Confirm'

import {applyQuery, discardDraft, observeNow, publish, type MachineChanges, type Sent} from './api'
import {Deployments} from './Deployments'

const t = en.apply

const STATE_TONE: Record<MachineChanges['state'], Tone | undefined> = {
    first: 'info',
    changed: 'warning',
    unchanged: undefined,
    waiting: 'warning',
    'not joined': undefined,
    removed: 'danger',
}
const KIND_TONE: Record<string, Tone> = {added: 'success', removed: 'danger', changed: 'warning'}
const SENDS = new Set<MachineChanges['state']>(['first', 'changed'])
/** What Apply shows a card for: a document to send, one waiting for facts, a machine leaving. The rest is one line. */
const SHOWN = new Set<MachineChanges['state']>(['first', 'changed', 'waiting', 'removed'])

export function ApplyPage() {
    const preview = useSuspenseQuery(applyQuery).data
    const network = useSuspenseQuery(networkQuery).data
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const [sent, setSent] = useState<Sent[] | null>(null)
    const [needsKit, setNeedsKit] = useState(false)

    const send = preview.machines.filter((m) => SENDS.has(m.state))
    const quiet = preview.machines.filter((m) => !SHOWN.has(m.state))
    const kitMissing = network.recovery === null || needsKit
    const canPublish = preview.blocked.length === 0 && (preview.edited || send.length > 0)

    const doPublish = useMutation({
        mutationFn: () => stepUp(() => publish(preview.revision, preview.digest)),
        onSuccess: async (result) => {
            setSent(result.sent)
            await Promise.all([
                draftChanged(queryClient),
                queryClient.invalidateQueries({queryKey: ['machines']}),
                queryClient.invalidateQueries({queryKey: ['topology']}),
                queryClient.invalidateQueries({queryKey: ['backups']}),
            ])
        },
        onError: async (error) => {
            notifyError(error)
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

    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
                description={t.description}
                meta={
                    <>
                        <Badge variant='outline'>{t.revision(preview.revision)}</Badge>
                        {preview.edited && (
                            <Badge
                                variant='soft'
                                tone='warning'
                            >
                                {t.edited}
                            </Badge>
                        )}
                    </>
                }
                actions={
                    <>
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
                    </>
                }
            />

            {sent && <PickUp sent={sent} />}

            {preview.blocked.length > 0 && (
                <Alert tone='danger'>
                    <AlertTitle>{t.blocked}</AlertTitle>
                    <AlertDescription>
                        <ul className='list-disc pl-4'>
                            {preview.blocked.map((b) => (
                                <li key={b}>{b}</li>
                            ))}
                        </ul>
                    </AlertDescription>
                </Alert>
            )}
            {kitMissing && (
                <Alert tone='warning'>
                    <AlertDescription className='flex flex-wrap items-center justify-between gap-3'>
                        {en.apiErrors['manager.recovery_kit']}
                        <Button
                            asChild
                            size='sm'
                            variant='secondary'
                        >
                            <Link to='/settings/backups'>
                                <KeyRound />
                                {t.makeKit}
                            </Link>
                        </Button>
                    </AlertDescription>
                </Alert>
            )}
            {preview.waiting.length > 0 && (
                <Lines
                    title={t.waiting}
                    lines={preview.waiting}
                />
            )}
            {preview.verdicts.length > 0 && (
                <Lines
                    title={t.verdicts}
                    lines={preview.verdicts}
                />
            )}

            <StatGroup
                aria-label={t.title}
                minItemWidth={150}
            >
                <Stat
                    label={t.toSend}
                    value={send.length}
                    tone={send.length ? 'primary' : undefined}
                />
                <Stat
                    label={t.waiting}
                    value={preview.machines.filter((m) => m.state === 'waiting').length}
                />
                <Stat
                    label={t.unchanged}
                    value={preview.machines.filter((m) => m.state === 'unchanged').length}
                />
                <Stat
                    label={t.removed}
                    value={preview.machines.filter((m) => m.state === 'removed').length}
                />
            </StatGroup>

            {preview.machines.length === 0 && <p className='text-sm text-(--mz-text-dim)'>{t.none}</p>}
            {preview.machines
                .filter((m) => SHOWN.has(m.state))
                .map((m) => (
                    <MachineCard
                        key={m.name}
                        machine={m}
                    />
                ))}
            {quiet.length > 0 && <Quiet machines={quiet} />}
            <Deployments />
        </div>
    )
}

function Lines({title, lines}: {title: string; lines: string[]}) {
    return (
        <Alert tone='info'>
            <AlertTitle>{title}</AlertTitle>
            <AlertDescription>
                <ul className='list-disc pl-4'>
                    {lines.map((line) => (
                        <li key={line}>{line}</li>
                    ))}
                </ul>
            </AlertDescription>
        </Alert>
    )
}

function MachineCard({machine: m}: {machine: MachineChanges}) {
    const c = t.columns
    return (
        <Card className='p-0'>
            <CardHeader className={`px-5 pt-5 ${m.changes?.length ? '' : 'pb-5'}`}>
                <CardTitle className='flex items-center gap-2'>
                    {m.name}
                    <span className='text-xs font-normal text-(--mz-text-dim)'>{m.kind}</span>
                </CardTitle>
                {m.against && <CardDescription>{t.against[m.against]}</CardDescription>}
                <CardAction className='flex items-center gap-2'>
                    {m.digest && <code className='font-mono text-xs text-(--mz-text-dim)'>{m.digest.slice(0, 8)}</code>}
                    <Badge
                        variant='soft'
                        tone={STATE_TONE[m.state]}
                    >
                        {t.states[m.state]}
                    </Badge>
                </CardAction>
            </CardHeader>
            {m.changes && m.changes.length > 0 && (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{c.section}</TableHead>
                            <TableHead>{c.name}</TableHead>
                            <TableHead>{c.item}</TableHead>
                            <TableHead>{c.change}</TableHead>
                            <TableHead>{c.summary}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {m.changes.map((ch, i) => (
                            <TableRow key={i}>
                                <TableCell className='text-xs text-(--mz-text-dim)'>{ch.section}</TableCell>
                                <TableCell className='font-mono text-xs'>{ch.name}</TableCell>
                                <TableCell className='text-xs'>{ch.item ?? en.common.none}</TableCell>
                                <TableCell>
                                    <Badge
                                        variant='soft'
                                        tone={KIND_TONE[ch.kind]}
                                    >
                                        {t.kinds[ch.kind]}
                                    </Badge>
                                </TableCell>
                                <TableCell className='text-xs break-all'>
                                    <span className='font-mono'>{ch.summary}</span>
                                    {/* Why the manager's value replaces what a machine taken over held. */}
                                    {ch.reason && (
                                        <span className='mt-0.5 block font-sans text-(--mz-text-dim)'>
                                            {t.columns.reason}: {ch.reason}
                                        </span>
                                    )}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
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
            <CollapsibleTrigger asChild>
                <Button
                    variant='ghost'
                    size='sm'
                    className='group w-fit text-(--mz-text-dim)'
                >
                    <ChevronDown className='transition-transform group-data-[state=open]:rotate-180' />
                    {t.quiet(counts)}
                </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className='flex flex-wrap gap-2 pt-2'>
                {machines.map((m) => (
                    <Badge
                        key={m.name}
                        variant='soft'
                        tone={STATE_TONE[m.state]}
                    >
                        {m.name} · {t.states[m.state]}
                    </Badge>
                ))}
            </CollapsibleContent>
        </Collapsible>
    )
}

type Took = 'applied' | 'refused' | 'waiting'

/** Whether a machine's row says it took the document of serial: applied, refused, or not yet. */
function took(m: Machine | undefined, serial: number): Took {
    if ((m?.sync?.applied?.serial ?? 0) >= serial) return 'applied'
    if ((m?.sync?.refused?.serial ?? 0) >= serial) return 'refused'
    return 'waiting'
}

/**
 * What Publish sent, then each machine picking it up as its row comes in. The manager reads their rows every 30 s
 * for 10 minutes after a Publish, so this polls the machines more often meanwhile.
 */
function PickUp({sent}: {sent: Sent[]}) {
    const machines = useQuery({...machinesQuery, refetchInterval: 10_000}).data ?? []
    const by = new Map(machines.map((m) => [m.name, m]))
    const ok = sent.filter((s) => s.serial != null)
    const done = ok.filter((s) => took(by.get(s.name), s.serial ?? 0) !== 'waiting').length
    return (
        <Card>
            <CardHeader>
                <CardTitle className='flex flex-wrap items-center gap-2'>
                    <CircleCheck className='size-4 text-(--mz-success-text)' />
                    {t.published}
                    {ok.length > 0 && (
                        <Badge
                            variant='soft'
                            tone={done === ok.length ? 'success' : 'warning'}
                        >
                            {t.pickedUpBy(done, ok.length)}
                        </Badge>
                    )}
                </CardTitle>
                <CardDescription>{sent.length === 0 ? t.noMachinesSent : t.pickup}</CardDescription>
            </CardHeader>
            {sent.length > 0 && (
                <CardContent className='flex flex-col gap-4'>
                    <ul
                        aria-live='polite'
                        className='flex flex-col divide-y divide-(--mz-border) text-sm'
                    >
                        {sent.map((s) => (
                            <PickUpRow
                                key={s.name}
                                sent={s}
                                machine={by.get(s.name)}
                            />
                        ))}
                    </ul>
                    {done < ok.length && (
                        <div className='flex flex-col gap-1.5'>
                            <span className='text-xs text-(--mz-text-dim)'>{t.pickupNow}</span>
                            <Command text={SYNC_NOW} />
                        </div>
                    )}
                </CardContent>
            )}
        </Card>
    )
}

function PickUpRow({sent: s, machine}: {sent: Sent; machine?: Machine}) {
    const state = s.serial != null ? took(machine, s.serial) : null
    const why = machine?.sync?.refused?.why ?? machine?.sync?.refused?.step ?? ''
    return (
        <li className='flex flex-wrap items-center gap-x-3 gap-y-1 py-2'>
            {state === 'applied' && <CircleCheck className='size-4 text-(--mz-success-text)' />}
            {state === 'refused' && <CircleX className='size-4 text-(--mz-danger-text)' />}
            {state === 'waiting' && <Spinner label={null} />}
            {state === null && <CircleAlert className='size-4 text-(--mz-danger-text)' />}
            <span className='font-medium'>{s.name}</span>
            {s.serial != null && <span className='text-xs text-(--mz-text-dim)'>{t.serial(s.serial)}</span>}
            <span
                className={
                    state === 'applied'
                        ? 'text-(--mz-success-text)'
                        : state === 'waiting'
                          ? 'text-(--mz-text-dim)'
                          : 'text-(--mz-danger-text)'
                }
            >
                {state === 'applied'
                    ? t.appliedIt
                    : state === 'refused'
                      ? t.refusedIt(why)
                      : state === 'waiting'
                        ? t.waitingFor(s.name)
                        : `${t.failed}: ${s.error}`}
            </span>
            {state === 'waiting' && machine && (
                <span className='ml-auto text-xs text-(--mz-text-dim)'>{pollsEvery(machine)}</span>
            )}
        </li>
    )
}
