import {cn} from '@morze/ui'
import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    Check,
    ChevronDown,
    ChevronRight,
    ChevronUp,
    CirclePause,
    CircleX,
    Clock,
    KeyRound,
    LogOut,
    Package,
    Pencil,
    RefreshCw,
    Send,
    Server,
    SlidersHorizontal,
    TriangleAlert,
    Undo2,
    type LucideIcon,
} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError, StepUpCancelled, useStepUp} from '@/features/auth/StepUp'
import {devicesQuery, type Device} from '@/features/devices/api'
import {sentence} from '@/features/devices/DevicesPage'
import '@/features/devices/devices.css'
import {machinesQuery, shownName} from '@/features/machines/api'
import {pollsEvery} from '@/features/machines/health'
import {draftChanged, networkQuery, notNow, type NetworkView} from '@/features/network/api'
import type {UpdateLine} from '@/features/network/updates'
import {errorText, isCode} from '@/shared/api/client'
import {namedIn, useCdnIndex} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'
import {Button, buttonClass} from '@/shared/ui/Button'
import {Card, Row, RowList, SectionHeader} from '@/shared/ui/Card'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {Hint, Tip} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'
import {KIND_ICON} from '@/shared/ui/MachineTag'

import {applyQuery, discardDraft, observeNow, publish, type MachineChanges, type Preview} from './api'
import {Deployments, Rollout} from './Deployments'
import {preflight, type Preflight} from './preflight'
import {inLine, useRollout, WavesRow} from './Waves'

const t = en.apply

type Change = NonNullable<MachineChanges['changes']>[number]

const SENDS = new Set<MachineChanges['state']>(['first', 'changed'])
/** What Apply shows a card for: a document to send, one waiting for facts, a machine leaving. The rest is one line. */
const SHOWN = new Set<MachineChanges['state']>(['first', 'changed', 'waiting', 'removed'])
const SECTION_ICON: Record<Change['section'], LucideIcon> = {
    parameters: SlidersHorizontal,
    secrets: KeyRound,
    release: Package,
}
const SIGN = {added: '+', removed: '−', changed: '~'} as const
const SIGN_CLASS = {added: 'k-change--add', removed: 'k-change--del', changed: 'k-change--mod'} as const

/** An age recipient is 62 characters: its start and end tell one from another. */
const shortRecipient = (r: string) => (r.length > 20 ? `${r.slice(0, 7)}…${r.slice(-4)}` : r)

const counts = (rows: Change[]) => {
    const n = (kind: Change['kind']) => rows.filter((c) => c.kind === kind).length
    return {added: n('added'), removed: n('removed'), changed: n('changed')}
}

function Counts({rows}: {rows: Change[]}) {
    const {added, removed, changed} = counts(rows)
    return (
        <span
            className='k-counts'
            aria-label={t.counts(added, removed, changed)}
        >
            {added > 0 && <span className='k-counts__add'>+{added}</span>}
            {removed > 0 && <span className='k-counts__del'>−{removed}</span>}
            {changed > 0 && <span className='k-counts__mod'>~{changed}</span>}
        </span>
    )
}

export function ApplyPage() {
    const preview = useSuspenseQuery(applyQuery).data
    const network = useSuspenseQuery(networkQuery).data
    const waves = useRollout()
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const reasonId = useId()
    const [failure, setFailure] = useState<{title: string; text: string} | null>(null)
    const [needsKit, setNeedsKit] = useState(false)
    const [asking, setAsking] = useState(false)

    const send = preview.machines.filter((m) => SENDS.has(m.state))
    const changes = send.reduce((n, m) => n + (m.changes?.length ?? 0), 0)
    const something = preview.edited || send.length > 0
    const p = preflight(preview.blocked, preview.machines, needsKit ? null : (network.recovery ?? null))
    const open = +(p.authority === 'todo') + +(p.kit === 'todo') + p.takenOver.length + p.other.length
    const canPublish = something && preview.blocked.length === 0 && open === 0

    const doPublish = useMutation({
        mutationFn: () => stepUp(() => publish(preview.revision, preview.digest)),
        onMutate: () => setFailure(null),
        onSuccess: async (result) => {
            if (result.sent.length)
                toast({title: t.published(preview.revision), description: t.fetching(result.sent.length), icon: Send})
            else toast({title: t.liveNow, description: t.noMachinesSent, tone: 'warning'})
            await Promise.all([
                draftChanged(queryClient),
                queryClient.invalidateQueries({queryKey: ['rollout']}),
                queryClient.invalidateQueries({queryKey: ['deployments']}),
                queryClient.invalidateQueries({queryKey: ['machines']}),
                queryClient.invalidateQueries({queryKey: ['topology']}),
                queryClient.invalidateQueries({queryKey: ['backups']}),
            ])
        },
        onError: async (error) => {
            if (error instanceof StepUpCancelled) return
            // Publish sends only what was previewed, and waits for a machine taken over: show the diff as it is now.
            const moved = isCode(error, 'manager.stale') || isCode(error, 'manager.waiting')
            setFailure(moved ? {title: t.stale, text: t.staleLine} : {title: t.failed, text: errorText(error)})
            if (isCode(error, 'manager.recovery_kit')) setNeedsKit(true)
            if (moved) await draftChanged(queryClient)
        },
    })
    const discard = useMutation({
        mutationFn: discardDraft,
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: t.discarded, icon: Undo2})
        },
        onError: notifyError,
    })
    const refresh = useMutation({
        mutationFn: observeNow,
        onSuccess: async () => {
            await queryClient.invalidateQueries()
            toast({title: t.refreshed, icon: Check})
        },
        onError: notifyError,
    })

    const headline = send.length ? (changes ? t.changesOn(changes, send.length) : t.documents(send.length)) : t.edited
    const actions = (
        <div className='k-page-header__actions'>
            <Button
                variant='ghost'
                loading={refresh.isPending}
                onClick={() => refresh.mutate()}
            >
                <RefreshCw className='k-icon' />
                {t.refresh}
            </Button>
            {preview.edited && (
                <ConfirmDialog
                    title={t.discardTitle}
                    description={t.discardDescription(changes)}
                    confirm={t.discard}
                    danger
                    onConfirm={() => discard.mutate()}
                    trigger={
                        <Button variant='secondary'>
                            <Undo2 className='k-icon' />
                            {t.discard}
                        </Button>
                    }
                />
            )}
            <Button
                variant='primary'
                disabled={!canPublish}
                loading={doPublish.isPending}
                aria-describedby={something && open > 0 ? reasonId : undefined}
                onClick={() => setAsking(true)}
            >
                <Send className='k-icon' />
                {something ? t.publish : t.nothing}
            </Button>
        </div>
    )

    return (
        <>
            <div className='k-page-header k-applybar'>
                <div className='k-page-header__body'>
                    <h1 className='k-page-header__title'>{t.title}</h1>
                    <p className='k-page-header__status'>
                        {something
                            ? sentence([
                                  <span className='k-strong'>{headline}</span>,
                                  t.draftRevision(preview.revision),
                              ])
                            : sentence([t.live, t.revision(preview.revision)])}
                    </p>
                </div>
                {something && open > 0 ? (
                    <div className='k-applybar__actions'>
                        {actions}
                        <span
                            id={reasonId}
                            className='k-applybar__reason'
                        >
                            <TriangleAlert className='k-icon' />
                            {t.waitsFor(open)}
                        </span>
                    </div>
                ) : (
                    actions
                )}
            </div>
            <div className='k-apply'>
                {failure && (
                    <div
                        className='k-alert'
                        role='alert'
                    >
                        <CircleX className='k-icon' />
                        <span>
                            <strong>{failure.title}</strong>
                            {failure.text}
                        </span>
                    </div>
                )}
                {waves && (
                    <section className='k-card'>
                        <ul className='k-rows'>
                            <WavesRow rollout={waves} />
                        </ul>
                    </section>
                )}
                <Rollout />
                {something &&
                    (open > 0 ? (
                        <BeforePublish
                            p={p}
                            machines={preview.machines}
                            onRefresh={() => refresh.mutate()}
                            refreshing={refresh.isPending}
                        />
                    ) : (
                        <ReadyLine
                            p={p}
                            preview={preview}
                            recovery={network.recovery ?? null}
                        />
                    ))}
                <Drafted network={network} />
                {something && (
                    <Changes
                        machines={preview.machines}
                        waves={preview.waves ?? []}
                        blocked={open > 0}
                    />
                )}
                <Deployments />
            </div>
            <PublishDialog
                open={asking}
                onOpenChange={setAsking}
                send={send}
                onConfirm={() => doPublish.mutate()}
            />
        </>
    )
}

/** The releases the manager drafted, a row each kind, each with Not now: out of the draft, the other edits kept. */
function Drafted({network}: {network: NetworkView}) {
    const queryClient = useQueryClient()
    const drafted = Object.entries(network.drafted ?? {}) as [UpdateLine, string][]
    const notNowFor = useMutation({
        mutationFn: ([kind]: [UpdateLine, string]) => notNow(kind),
        // The version the manager set aside, as it says: a round may have drafted a newer one since the page read.
        onSuccess: async (view, [kind, version]) => {
            await draftChanged(queryClient)
            const release = `${en.network.kindRelease[kind]} ${view.set_aside?.[kind] ?? version}`
            toast({title: en.network.next.setAside(release), icon: CirclePause})
        },
        onError: notifyError,
    })
    if (!drafted.length) return null
    return (
        <Card title={t.draftedTitle}>
            <RowList>
                {drafted.map(([kind, version]) => (
                    <Row
                        key={kind}
                        icon={KIND_ICON[kind] ?? Package}
                        title={`${en.network.kindRelease[kind]} ${version}`}
                        end={
                            <Hint content={t.notNowHint}>
                                <Button
                                    variant='ghost'
                                    size='sm'
                                    loading={notNowFor.isPending && notNowFor.variables[0] === kind}
                                    onClick={() => notNowFor.mutate([kind, version])}
                                >
                                    {t.notNow}
                                </Button>
                            </Hint>
                        }
                    />
                ))}
            </RowList>
        </Card>
    )
}

/** Before Publish, all done: one quiet line naming what was checked, each with its line on hover; the verdicts after. */
function ReadyLine({p, preview, recovery}: {p: Preflight; preview: Preview; recovery: string | null}) {
    const [open, setOpen] = useState(false)
    const {verdicts} = preview
    return (
        <div>
            <div
                className='k-ready'
                role='region'
                aria-label={t.before}
            >
                <span className='k-ready__icon'>
                    <Check className='k-icon' />
                </span>
                <span>
                    <strong>{t.ready}</strong>
                    <span className='k-sep'>·</span>
                    <Tip content={t.checks.bucketDone}>{t.checks.bucket}</Tip>,{' '}
                    <Tip content={recovery ? t.checks.kitDone(shortRecipient(recovery)) : t.checks.kit}>
                        {t.checks.kit}
                    </Tip>
                    , <Tip content={t.checks.factsDone}>{t.checks.facts}</Tip>
                    {p.waiting.length > 0 && (
                        <span className='k-ready__warn'>
                            <span className='k-sep'>·</span>
                            {t.checks.waiting(p.waiting)}
                        </span>
                    )}
                </span>
                {verdicts.length > 0 && (
                    <span className='k-ready__end'>
                        <button
                            type='button'
                            className='k-quietline'
                            aria-expanded={open}
                            onClick={() => setOpen(!open)}
                        >
                            {t.verdicts(verdicts.length)}
                            {open ? (
                                <ChevronUp className='k-icon k-icon--sm' />
                            ) : (
                                <ChevronDown className='k-icon k-icon--sm' />
                            )}
                        </button>
                    </span>
                )}
            </div>
            {open && (
                <ul
                    className='k-verdicts mt-0'
                    aria-label={t.verdictsLabel}
                >
                    {verdicts.map((v) => (
                        <li key={v}>{v}</li>
                    ))}
                </ul>
            )}
        </div>
    )
}

/** A to-do before Publish, with its own icon (a clock while it waits); IssueRow is a check's, by tone. */
function TodoRow({
    icon: Icon,
    title,
    evidence,
    links,
    action,
}: {
    icon: LucideIcon
    title: ReactNode
    evidence?: ReactNode
    links?: ReactNode
    action?: ReactNode
}) {
    return (
        <div className='k-issue k-issue--warn'>
            <span className='k-issue__icon'>
                <Icon className='k-icon' />
            </span>
            <div className='k-issue__main'>
                <span className='k-issue__title'>{title}</span>
                {evidence && <span className='k-issue__evidence'>{evidence}</span>}
                {links && <div className='k-issue__links'>{links}</div>}
            </div>
            {action && <div className='k-issue__actions'>{action}</div>}
        </div>
    )
}

function KindIcon({icon: Icon}: {icon: LucideIcon}) {
    return <Icon className='k-icon k-icon--sm' />
}

/** Before Publish, while it waits: only what is still open, each with the action that clears it. */
function BeforePublish({
    p,
    machines,
    onRefresh,
    refreshing,
}: {
    p: Preflight
    machines: MachineChanges[]
    onRefresh: () => void
    refreshing: boolean
}) {
    const kindOf = (name: string) => KIND_ICON[machines.find((m) => m.name === name)?.kind ?? ''] ?? Server
    const open = +(p.authority === 'todo') + +(p.kit === 'todo') + p.takenOver.length + p.other.length
    return (
        <Card
            title={t.before}
            meta={t.open(open)}
        >
            <div className='k-rows'>
                {p.authority === 'todo' && (
                    <TodoRow
                        icon={TriangleAlert}
                        title={t.authority.todo}
                        evidence={t.authority.hint}
                        action={
                            <Link
                                to='/start'
                                className={buttonClass({size: 'sm'})}
                            >
                                {t.authority.action}
                            </Link>
                        }
                    />
                )}
                {p.kit === 'todo' && (
                    <TodoRow
                        icon={TriangleAlert}
                        title={t.kit.todo}
                        evidence={t.kit.hint}
                        action={
                            <Link
                                to='/settings/backups'
                                className={buttonClass({size: 'sm'})}
                            >
                                {t.kit.action}
                            </Link>
                        }
                    />
                )}
                {p.takenOver.map((name) => (
                    <TodoRow
                        key={name}
                        icon={Clock}
                        title={t.facts.waits(name)}
                        evidence={t.facts.hint}
                        links={
                            <Link
                                to='/machines/$name'
                                params={{name}}
                                className='k-mlink'
                            >
                                <KindIcon icon={kindOf(name)} />
                                {name}
                            </Link>
                        }
                        action={
                            <Button
                                size='sm'
                                loading={refreshing}
                                onClick={onRefresh}
                            >
                                <RefreshCw className='k-icon k-icon--sm' />
                                {t.refresh}
                            </Button>
                        }
                    />
                ))}
                {p.other.map((line) => (
                    <TodoRow
                        key={line}
                        icon={TriangleAlert}
                        title={line}
                    />
                ))}
            </div>
        </Card>
    )
}

/**
 * Each machine whose document changes, folded to its counts; the first one open, and every one with Expand all. The
 * waves a release goes out in, beside the title.
 */
function Changes({machines, waves, blocked}: {machines: MachineChanges[]; waves: string[][]; blocked: boolean}) {
    const [unchanged, setUnchanged] = useState(false)
    // A server's group, beside its kind: the fleet's rows have it, the preview not.
    const fleet = useQuery(machinesQuery).data ?? []
    const groupOf = (name: string) => fleet.find((m) => m.name === name)?.server?.group
    // A cover app by its product on its host, as the fleet's rows name it.
    const labelOf = (name: string) => ((f) => (f ? shownName(f) : name))(fleet.find((m) => m.name === name))
    const shown = machines.filter((m) => SHOWN.has(m.state))
    const quiet = machines.filter((m) => !SHOWN.has(m.state))
    const withChanges = shown.filter((m) => m.changes?.length)
    const [open, setOpen] = useState(() => new Set(blocked ? [] : withChanges.slice(0, 1).map((m) => m.name)))
    const all = withChanges.length > 0 && withChanges.every((m) => open.has(m.name))
    const toggle = (name: string) =>
        setOpen((now) => {
            const next = new Set(now)
            if (!next.delete(name)) next.add(name)
            return next
        })
    const card = (m: MachineChanges) => (
        <MachineCard
            key={m.name}
            machine={m}
            label={labelOf(m.name)}
            group={groupOf(m.name)}
            open={open.has(m.name)}
            onToggle={() => toggle(m.name)}
        />
    )
    return (
        <section>
            <SectionHeader
                title={blocked ? t.wouldGo : t.changes}
                meta={
                    waves.length > 0 && (
                        <>
                            <Tip content={en.waves.inWavesTip}>{en.waves.inWaves(waves.length)}</Tip>: {inLine(waves)}
                        </>
                    )
                }
                actions={
                    withChanges.length > 1 && (
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={() => setOpen(all ? new Set() : new Set(withChanges.map((m) => m.name)))}
                        >
                            {all ? t.collapseAll : t.expandAll}
                        </Button>
                    )
                }
            />
            {machines.length === 0 ? (
                <p className='k-hint'>{t.none}</p>
            ) : (
                shown.length > 0 && <div className='k-mcards'>{shown.map(card)}</div>
            )}
            {quiet.length > 0 && (
                <p className='k-after'>
                    <button
                        type='button'
                        className='k-quietline'
                        aria-expanded={unchanged}
                        onClick={() => setUnchanged(!unchanged)}
                    >
                        {unchanged ? (
                            <ChevronDown className='k-icon k-icon--sm' />
                        ) : (
                            <ChevronRight className='k-icon k-icon--sm' />
                        )}
                        {t.quiet(
                            [...new Set(quiet.map((m) => m.state))].map((s) =>
                                t.quietCount(quiet.filter((m) => m.state === s).length, t.states[s] ?? s),
                            ),
                            quiet.map((m) => m.name),
                        )}
                    </button>
                </p>
            )}
            {/* Below its line, which stays where it was: unfolding never moves it. */}
            {unchanged && quiet.length > 0 && <div className='k-mcards'>{quiet.map(card)}</div>}
        </section>
    )
}

type CardProps = {machine: MachineChanges; label: string; group?: string | null; open: boolean; onToggle: () => void}

function MachineCard({machine: m, label, group, open, onToggle}: CardProps) {
    const rows = m.changes ?? []
    const Kind = KIND_ICON[m.kind] ?? Server
    const Chev = open ? ChevronDown : ChevronRight
    // Taken over and waiting, the Before Publish row says it; otherwise what the diff is against, or what waits.
    const reported = m.against === 'reported'
    const end =
        m.state === 'removed'
            ? t.keepsApplied
            : m.state === 'waiting'
              ? !reported && t.waitsWith
              : reported && t.against
    const head = (
        <>
            <span
                className='k-mcard__chev'
                style={rows.length ? undefined : {visibility: 'hidden'}}
            >
                <Chev className='k-icon' />
            </span>
            <span className='k-mcard__kind'>
                <Kind className='k-icon' />
            </span>
            <span className='k-mcard__name'>{label}</span>
            <span className='k-mcard__meta'>
                {[en.forms.kinds[m.kind] ?? m.kind, group].filter(Boolean).join(' · ')}
            </span>
            {rows.length > 0 && <Counts rows={rows} />}
            {m.state === 'first' && <Tag tone='info'>{t.states.first}</Tag>}
            {m.state === 'waiting' && (
                <StatusText
                    tone='warn'
                    icon={Clock}
                >
                    {t.states.waiting}
                </StatusText>
            )}
            {m.state === 'removed' && <StatusText tone='bad'>{t.states.removed}</StatusText>}
            {end && <span className='k-mcard__end'>{end}</span>}
        </>
    )
    return (
        <section
            className={cn('k-card k-mcard', open && 'is-open')}
            aria-label={m.name}
        >
            {rows.length ? (
                <button
                    type='button'
                    className='k-mcard__head'
                    aria-expanded={open}
                    onClick={onToggle}
                >
                    {head}
                </button>
            ) : (
                <div className='k-mcard__head'>{head}</div>
            )}
            {open && rows.length > 0 && (
                <div className='k-changes'>
                    {rows.map((c, i) => (
                        <ChangeLine
                            key={i}
                            change={c}
                        />
                    ))}
                </div>
            )}
            {open && m.against === 'reported' && <p className='k-mcard__note'>{t.reportedHint}</p>}
        </section>
    )
}

/** A line's words diffed, + and − each, so a host shows only where it changed: pools, relay flags, CDN extras. */
function Words({change: c}: {change: Change}) {
    const index = useCdnIndex()
    const named = (w: string) => {
        const name = namedIn(w, index)
        return name && <span className='k-muted'> {name}</span>
    }
    const [was = '', is = ''] = c.kind === 'changed' ? c.summary.split(' → ') : [c.summary, c.summary]
    const drop = (line: string) => line.split(' ').filter((w) => w && w !== c.item)
    const a = drop(was)
    const b = drop(is)
    if (c.kind !== 'changed')
        return (
            <span className='k-words'>
                {b.map((w, i) => (
                    <span key={`${i}${w}`}>
                        {i > 0 && ' '}
                        {w}
                        {named(w)}
                    </span>
                ))}
            </span>
        )
    return (
        <span className='k-words'>
            {b
                .filter((w) => !a.includes(w))
                .map((w) => (
                    <span
                        key={`+${w}`}
                        className='k-words__add'
                    >
                        +{w}
                        {named(w)}
                    </span>
                ))}
            {a
                .filter((w) => !b.includes(w))
                .map((w) => (
                    <span
                        key={`−${w}`}
                        className='k-words__del'
                    >
                        −{w}
                        {named(w)}
                    </span>
                ))}
        </span>
    )
}

const WORDS = new Set(['pools', 'relay_flags', 'cdn_extra'])

/** One change: its section, its sign, what it is, and the summary when it says more than the sign. */
function ChangeLine({change: c}: {change: Change}) {
    const named = namedIn(c.name === 'cdn_extra' ? (c.item ?? '') : '', useCdnIndex())
    const Section = SECTION_ICON[c.section]
    // A line's own words ("added", "changed") say no more than its sign.
    const generic = c.summary === c.kind
    const keyed = !!c.item
    const item = keyed ? c.item : c.name
    const name = keyed ? (t.lineNames[c.name] ?? c.name) : c.section === 'release' ? null : t.sections[c.section]
    const summary = generic ? null : WORDS.has(c.name) ? (
        <Words change={c} />
    ) : keyed || c.section === 'release' ? (
        c.summary
    ) : (
        <span className='k-mono'>{c.summary}</span>
    )
    return (
        <div className={cn('k-change', SIGN_CLASS[c.kind])}>
            <span className='k-change__sec'>
                <Section className='k-icon' />
                <span className='sr-only'>{t.sections[c.section]}</span>
            </span>
            <span className='k-change__sign'>
                {SIGN[c.kind]}
                <span className='sr-only'> {t.kinds[c.kind]}</span>
            </span>
            <span className='k-change__what'>
                <span className='k-change__item'>
                    {item}
                    {named && <span className='k-muted'> {named}</span>}
                </span>
                {name && <span className='k-change__name'>{name}</span>}
            </span>
            <span className='k-change__summary'>
                {summary}
                {/* Why the manager's value replaces what a machine taken over held. */}
                {c.reason && <span className='k-change__why'>{t.why(c.reason)}</span>}
            </span>
        </div>
    )
}

/** What a device owner has to do once the draft is applied: new links to hand over, access ending, a name changing. */
function owners(devices: Device[]) {
    const lines: {icon: LucideIcon; warn?: boolean; name: string; text: string}[] = []
    for (const d of devices) {
        if (d.state === 'moved')
            lines.push({icon: TriangleAlert, warn: true, name: d.name, text: t.owners.moved(d.group)})
        if (d.state === 'renewed') lines.push({icon: TriangleAlert, warn: true, name: d.name, text: t.owners.renewed})
        if (d.state === 'revoked') lines.push({icon: LogOut, name: d.name, text: t.owners.revoked(d.group)})
        if (d.state === 'renamed') lines.push({icon: Pencil, name: d.name, text: t.owners.renamed})
    }
    // The ones with links to hand over first.
    return lines.sort((a, b) => +!!b.warn - +!!a.warn)
}

/** Publish asks once: the machines it sends to, and what device owners do afterwards; then the step-up. */
function PublishDialog({
    open,
    onOpenChange,
    send,
    onConfirm,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    send: MachineChanges[]
    onConfirm: () => void
}) {
    const devices = useQuery({...devicesQuery, enabled: open}).data ?? []
    const machines = useQuery({...machinesQuery, enabled: open}).data ?? []
    const polls = new Map(machines.map((m) => [m.name, pollsEvery(m)]))
    const told = owners(devices)
    return (
        <ConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            size='md'
            title={t.publishTitle(send.length)}
            description={t.publishDescription}
            confirm={t.publish}
            icon={Send}
            note={
                <>
                    <KeyRound className='k-icon k-icon--sm' />
                    {t.asksStepUp}
                </>
            }
            onConfirm={onConfirm}
        >
            <div className='k-fields'>
                {send.length > 0 && (
                    <div className='k-rows k-publish-machines'>
                        {send.map((m) => {
                            const Kind = KIND_ICON[m.kind] ?? Server
                            return (
                                <div
                                    key={m.name}
                                    className='k-row'
                                >
                                    <span className='k-row__lead'>
                                        <Kind className='k-icon' />
                                    </span>
                                    <span className='k-row__main'>
                                        <span className='k-row__title'>{m.name}</span>
                                    </span>
                                    <Counts rows={m.changes ?? []} />
                                    <span className='k-row__end k-hint'>{polls.get(m.name)}</span>
                                </div>
                            )
                        })}
                    </div>
                )}
                {told.length > 0 && (
                    <div className='k-form-section'>
                        <h4 className='k-form-section__title'>{t.owners.title}</h4>
                        <ul className='k-owners'>
                            {told.map(({icon: Icon, warn, name, text}) => (
                                <li
                                    key={`${name}-${text}`}
                                    className={warn ? 'k-owners--warn' : undefined}
                                >
                                    <Icon className='k-icon' />
                                    <span>
                                        <strong>{name}</strong> {text}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>
        </ConfirmDialog>
    )
}
