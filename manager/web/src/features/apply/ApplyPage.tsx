import {
    Alert,
    AlertDescription,
    AlertTitle,
    Badge,
    Button,
    Card,
    CardAction,
    CardDescription,
    CardHeader,
    CardTitle,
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
import {KeyRound, RefreshCw, Send, Undo2} from 'lucide-react'
import {useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {machinesQuery} from '@/features/machines/api'
import {draftChanged, networkQuery} from '@/features/network/api'
import {isCode} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Confirm} from '@/shared/ui/Confirm'

import {applyQuery, discardDraft, observeNow, publish, type MachineChanges, type Sent} from './api'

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

export function ApplyPage() {
    const preview = useSuspenseQuery(applyQuery).data
    const network = useSuspenseQuery(networkQuery).data
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const [sent, setSent] = useState<Sent[] | null>(null)
    const [needsKit, setNeedsKit] = useState(false)

    const send = preview.machines.filter((m) => SENDS.has(m.state))
    const quiet = preview.machines.filter((m) => !SENDS.has(m.state) && m.state !== 'waiting')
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

            {sent && <Published sent={sent} />}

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
                .filter((m) => SENDS.has(m.state) || m.state === 'waiting')
                .map((m) => (
                    <MachineCard
                        key={m.name}
                        machine={m}
                    />
                ))}
            {quiet.length > 0 && (
                <Card>
                    <div className='flex flex-wrap items-center gap-2 text-sm'>
                        {quiet.map((m) => (
                            <Badge
                                key={m.name}
                                variant='soft'
                                tone={STATE_TONE[m.state]}
                                title={t.states[m.state]}
                            >
                                {m.name} · {t.states[m.state]}
                            </Badge>
                        ))}
                    </div>
                </Card>
            )}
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
            <CardHeader className='px-5 pt-5'>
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

/** What Publish sent, then how many have applied it, as their fleet rows say, every 30 s. */
function Published({sent}: {sent: Sent[]}) {
    const machines = useQuery({...machinesQuery, refetchInterval: 30_000}).data ?? []
    const ok = sent.filter((s) => s.serial != null)
    const applied = ok.filter((s) =>
        machines.some((m) => m.name === s.name && m.document.startsWith(`applied ${s.serial}`)),
    ).length
    return (
        <Alert
            tone='success'
            live
        >
            <AlertTitle className='flex flex-wrap items-center gap-2'>
                {t.published}
                {ok.length > 0 && <Badge variant='soft'>{t.appliedBy(applied, ok.length)}</Badge>}
            </AlertTitle>
            <AlertDescription>
                {sent.length === 0 ? (
                    t.noMachinesSent
                ) : (
                    <ul className='flex flex-col gap-0.5'>
                        {sent.map((s) => (
                            <li key={s.name}>
                                <span className='font-medium'>{s.name}</span>:{' '}
                                {s.serial != null ? t.serial(s.serial) : `${t.failed}: ${s.error}`}
                            </li>
                        ))}
                    </ul>
                )}
            </AlertDescription>
        </Alert>
    )
}
