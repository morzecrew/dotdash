import {DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {
    Check,
    ChevronDown,
    Cloud,
    CloudOff,
    Eye,
    ListChecks,
    MoveRight,
    Play,
    Settings as Gear,
    Trash2,
    TriangleAlert,
} from 'lucide-react'
import {useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {machinesQuery} from '@/features/machines/api'
import {agoParts, agoText} from '@/features/machines/health'
import {chart, coarser, SHARE_STEP, throughSteps, type Span} from '@/features/machines/history'
import {fig, Plot} from '@/features/machines/MetricDetail'
import {machinesChanged} from '@/features/machines/MachineEdit'
import {MachineLink} from '@/features/machines/Overview'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card, Row, RowList} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {EmptyState} from '@/shared/ui/EmptyState'
import {KeyValueList} from '@/shared/ui/KeyValueList'
import {KpiTile} from '@/shared/ui/KpiTile'
import {MenuContent, MenuItem, MenuSeparator} from '@/shared/ui/Menu'
import {PageHeader} from '@/shared/ui/PageHeader'
import {Picker} from '@/shared/ui/Picker'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'
import {Sparkline} from '@/shared/ui/Sparkline'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {Tip} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'

import {cdnHistoryQuery, cdnsQuery, deleteCdn, pauseCdn, type Cdn} from './api'
import {CdnSettingsDialog, ChecklistDialog, MoveDialog} from './CdnDialogs'
import {CdnState} from './CdnsPage'
import {cdnLabel, pct, setupSteps, stateOf} from './model'

const t = en.cdns
const p = t.page
const h = en.machines.history

type Open = 'settings' | 'move' | 'pause' | 'delete' | 'checklist' | null

/** A CDN's page, read-only: its figures, hosts, canaries' readings and history; edits behind Settings and Actions. */
export function CdnPage({id}: {id: string}) {
    const cdns = useSuspenseQuery(cdnsQuery).data
    const cdn = cdns.find((c) => c.id === id)
    if (!cdn)
        return (
            <EmptyState
                icon={CloudOff}
                title={en.apiErrors['manager.no_cdn'] ?? t.unnamed}
            />
        )
    return (
        <CdnView
            key={cdn.id}
            cdn={cdn}
        />
    )
}

function CdnView({cdn}: {cdn: Cdn}) {
    const [open, setOpen] = useState<Open>(null)
    const [shown, setShown] = useState<Cdn>(cdn)
    const machines = useQuery(machinesQuery).data ?? []
    const only = !!machines.find((m) => m.name === cdn.of)?.relay?.cdn_only
    const name = cdnLabel(cdn)
    const setup = cdn.state === 'planned' || cdn.state === 'trial'
    const s = stateOf(cdn)
    const sep = <span className='k-sep'>·</span>
    const close = () => setOpen(null)
    return (
        <div>
            <PageHeader
                icon={Cloud}
                title={
                    <>
                        {name} <Tag>{t.kinds[cdn.kind]}</Tag>
                        {cdn.paused && <Tag tone='warn'>{t.paused}</Tag>}
                        {!cdn.live && <Tag tone='draft'>{t.draft}</Tag>}
                    </>
                }
                status={
                    <>
                        {p.inFront} <MachineLink name={cdn.of} />
                        {only && (
                            <>
                                {sep}
                                <Tip content={t.cdnOnlyTip}>{t.cdnOnly}</Tip>
                            </>
                        )}
                        {sep}
                        <CdnState cdn={cdn} />
                        {cdn.through != null && s.tone !== 'muted' && (
                            <>
                                {' '}
                                <span>{p.over}</span>
                            </>
                        )}
                    </>
                }
                actions={
                    <Actions
                        cdn={cdn}
                        onOpen={setOpen}
                    />
                }
            />
            {setup ? (
                <Setup
                    cdn={cdn}
                    onChecklist={() => setOpen('checklist')}
                />
            ) : (
                <Tiles cdn={cdn} />
            )}
            {!!cdn.warnings?.length && (
                <div
                    className='k-callout mt-4'
                    role='status'
                >
                    <TriangleAlert className='k-icon' />
                    <span className='flex flex-col gap-1'>
                        {cdn.warnings.map((w) => (
                            <span key={w}>{w}</span>
                        ))}
                    </span>
                </div>
            )}
            <div className='mp-cols mp-cols--even mt-6'>
                <Hosts cdn={cdn} />
                <AsRead cdn={cdn} />
            </div>
            <CdnHistory cdn={cdn} />
            {open === 'settings' && (
                <CdnSettingsDialog
                    cdn={cdn}
                    onClose={close}
                />
            )}
            {open === 'move' && (
                <MoveDialog
                    cdn={cdn}
                    onClose={close}
                    onMoved={(moved) => {
                        setShown(moved)
                        setOpen('checklist')
                    }}
                />
            )}
            {open === 'checklist' && (
                <ChecklistDialog
                    cdn={shown.of === cdn.of ? cdn : shown}
                    onClose={close}
                />
            )}
            <PauseDialog
                cdn={cdn}
                open={open === 'pause'}
                onOpenChange={(o) => setOpen(o ? 'pause' : null)}
            />
            <DeleteDialog
                cdn={cdn}
                open={open === 'delete'}
                onOpenChange={(o) => setOpen(o ? 'delete' : null)}
            />
        </div>
    )
}

function Actions({cdn, onOpen}: {cdn: Cdn; onOpen: (o: Open) => void}) {
    return (
        <>
            <Button onClick={() => onOpen('settings')}>
                <Gear className='k-icon' />
                {t.settings}
            </Button>
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                    <Button>
                        {t.actions}
                        <ChevronDown className='k-icon k-icon--sm' />
                    </Button>
                </DropdownMenuTrigger>
                <MenuContent
                    aria-label={t.actionsFor(cdnLabel(cdn))}
                    className='w-75'
                >
                    <MenuItem
                        icon={ListChecks}
                        onSelect={() => onOpen('checklist')}
                    >
                        {p.checklist}…
                    </MenuItem>
                    <MenuItem
                        icon={MoveRight}
                        desc={t.moveDesc}
                        onSelect={() => onOpen('move')}
                    >
                        {t.move}…
                    </MenuItem>
                    {cdn.paused ? (
                        <MenuItem
                            icon={Play}
                            onSelect={() => onOpen('pause')}
                        >
                            {t.resume}…
                        </MenuItem>
                    ) : (
                        <MenuItem
                            icon={CloudOff}
                            desc={t.pauseDesc}
                            onSelect={() => onOpen('pause')}
                        >
                            {t.pause}…
                        </MenuItem>
                    )}
                    <MenuSeparator />
                    <MenuItem
                        icon={Trash2}
                        danger
                        desc={t.removeDesc}
                        onSelect={() => onOpen('delete')}
                    >
                        {t.remove}…
                    </MenuItem>
                </MenuContent>
            </DropdownMenu>
        </>
    )
}

/** Through, who reads it, whose devices get it, and when it was read last. */
function Tiles({cdn}: {cdn: Cdn}) {
    const share = pct(cdn.through)
    const hist = useQuery({...cdnHistoryQuery(cdn.id, 'day'), enabled: share != null}).data
    const canaries = [...new Set(cdn.seen?.map((s) => s.canary))]
    const through = [...new Set(cdn.seen?.filter((s) => s.through).map((s) => s.canary))]
    const at = Math.max(0, ...(cdn.seen ?? []).map((s) => s.at ?? 0))
    const [n, unit] = at ? agoParts(at) : [null, undefined]
    const bad = share != null && share < cdn.line
    return (
        <div className='k-kpis cd-kpis'>
            <KpiTile
                label={p.tiles.through}
                value={share ?? en.common.none}
                unit={share != null ? '%' : undefined}
                sub={p.line(cdn.line)}
                tone={bad ? 'bad' : share == null ? 'muted' : undefined}
                trend={
                    hist && (
                        <Sparkline
                            values={throughSteps(hist)}
                            tone={bad ? 'bad' : undefined}
                            threshold={cdn.line}
                        />
                    )
                }
            />
            <KpiTile
                label={p.tiles.canaries}
                value={canaries.length ? p.reach(through.length, canaries.length) : en.common.none}
                sub={canaries.length ? undefined : p.noCanary}
                tone={!canaries.length ? 'muted' : through.length < canaries.length ? 'bad' : undefined}
            />
            <KpiTile
                label={p.tiles.pools}
                value={cdn.pools?.length ? p.inPools(cdn.pools.join(', ')) : t.everyDevice}
            />
            <KpiTile
                label={p.tiles.reading}
                value={n ?? en.common.none}
                unit={unit}
                tone={n == null ? 'muted' : undefined}
            />
        </div>
    )
}

/** While planned or in trial: each step to its links, ticked as the manager sees it done. */
function Setup({cdn, onChecklist}: {cdn: Cdn; onChecklist: () => void}) {
    const steps = setupSteps(cdn)
    return (
        <section
            className='k-card'
            aria-label={p.setup}
        >
            <div className='k-card__head'>
                <h2 className='k-section-title'>{p.setup}</h2>
                <span className='k-section__meta'>{p.setupMeta}</span>
                <div className='k-section__actions'>
                    <Button
                        variant='ghost'
                        size='sm'
                        onClick={onChecklist}
                    >
                        <ListChecks className='k-icon k-icon--sm' />
                        {p.checklist}
                    </Button>
                </div>
            </div>
            <ol className='k-rows'>
                {steps.map((s, i) => (
                    <li
                        key={s.key}
                        className={s.done ? 'fr-step fr-step--done' : 'fr-step'}
                    >
                        <span className='fr-step__mark'>{s.done ? <Check className='k-icon' /> : i + 1}</span>
                        <div className='fr-step__main'>
                            <h3 className='fr-step__title'>{s.title}</h3>
                            {s.line && <span className='fr-step__meta'>{s.line}</span>}
                        </div>
                    </li>
                ))}
            </ol>
        </section>
    )
}

function Hosts({cdn}: {cdn: Cdn}) {
    return (
        <Card
            title={p.hosts}
            meta={p.hostsMeta}
        >
            {cdn.hosts.length ? (
                <RowList>
                    {cdn.hosts.map((x) => (
                        <Row
                            key={x.host}
                            icon={Cloud}
                            title={<Code value={x.host} />}
                            meta={
                                (x.path || x.extra) && (
                                    <>
                                        {x.path && <Tip content={p.gatewayPathTip}>{p.gatewayPath}</Tip>}
                                        {x.path && x.extra && ' · '}
                                        {x.extra && <Tip content={JSON.stringify(x.extra)}>{p.extra}</Tip>}
                                    </>
                                )
                            }
                            end={<CdnState cdn={{...x, line: cdn.line}} />}
                        />
                    ))}
                </RowList>
            ) : (
                <div className='k-card__body k-dim'>{t.hostsDoor}</div>
            )}
            {cdn.door && (
                <div className='k-card__body cd-door'>
                    <KeyValueList
                        items={[
                            {label: p.doorPort, value: cdn.door.port},
                            {label: p.edges, value: <DoorFrom cdn={cdn} />},
                        ]}
                    />
                </div>
            )}
        </Card>
    )
}

/** Whom the door answers, as its relay reports it; where the draft sets other edges, what Publish sets, in a tooltip. */
function DoorFrom({cdn}: {cdn: Cdn}) {
    const words = (from?: string[] | 'any' | null) =>
        from === 'any' ? p.anyAddress : from?.length ? from.join(', ') : p.noOne
    const list = Array.isArray(cdn.door?.from) && cdn.door.from.length > 0
    return (
        <Tip
            side='right'
            content={cdn.edges_next ? p.edgesNext(words(cdn.edges_next), cdn.of) : p.edgesTip}
        >
            <span className={list ? 'k-mono' : undefined}>{words(cdn.door?.from)}</span>
        </Tip>
    )
}

/** Each canary's newest reading of each host: through, or why not, and when. */
function AsRead({cdn}: {cdn: Cdn}) {
    const many = cdn.hosts.length > 1
    return (
        <Card
            title={p.asRead}
            meta={p.asReadMeta}
        >
            {cdn.seen?.length ? (
                <RowList>
                    {cdn.seen.map((s) => (
                        <Row
                            key={`${s.canary}@${s.group}/${s.host}`}
                            icon={Eye}
                            title={`${s.canary} · ${s.group}`}
                            meta={[many && s.host, s.at && agoText(s.at)].filter(Boolean).join(' · ') || undefined}
                            end={
                                s.through ? (
                                    <span className='k-dim'>{p.through}</span>
                                ) : (
                                    <StatusText
                                        tone='bad'
                                        icon
                                    >
                                        {en.machines.cdnWhy[s.why ?? 'unreachable']}
                                    </StatusText>
                                )
                            }
                        />
                    ))}
                </RowList>
            ) : (
                <div className='k-card__body k-dim'>{cdn.state === 'unchecked' && cdn.why ? cdn.why : p.noReading}</div>
            )}
        </Card>
    )
}

/** One line per host over the range, as every canary or one read it; its line dashed. */
function CdnHistory({cdn}: {cdn: Cdn}) {
    const [span, setSpan] = useState<Span>('day')
    const [canary, setCanary] = useState('')
    const machines = useQuery(machinesQuery).data ?? []
    const watchers = [
        ...new Set([
            ...machines.filter((m) => m.watches?.includes(cdn.of)).map((m) => m.name),
            ...(cdn.seen ?? []).map((s) => s.canary),
        ]),
    ].sort()
    const all = p.allCanaries
    const q = useQuery(cdnHistoryQuery(cdn.id, span, canary || undefined))
    const view = q.data && coarser(q.data, SHARE_STEP[span])
    const c = view && chart(view, ['cdn'])
    return (
        <section
            className='k-card mt-4'
            aria-label={p.history}
        >
            <div className='k-card__head'>
                <h2 className='k-section-title'>{p.history}</h2>
                <div className='k-section__actions cd-tools'>
                    <SegmentedControl
                        aria-label={h.range}
                        value={span}
                        onChange={setSpan}
                        options={(['day', 'week', 'month'] as const).map((s) => ({value: s, label: h.spans[s]}))}
                    />
                    {watchers.length > 1 && (
                        <Picker
                            aria-label={h.canary}
                            icon={Eye}
                            value={canary || all}
                            onChange={(v) => setCanary(v === all ? '' : v)}
                            options={[{value: all}, ...watchers.map((w) => ({value: w}))]}
                        />
                    )}
                </div>
            </div>
            <div className='k-card__body'>
                {c && c.lines.length ? (
                    <Plot
                        chart={c}
                        history={view}
                        family='path'
                        show='up'
                        span={span}
                        format={(v) => fig(v, '%')}
                        title={p.historyTitle}
                        slow={cdn.line}
                        cdnThrough={cdn.line}
                        rename={null}
                        renamedTo=''
                        lineName={(line) => line.replace(/^cdn:/, '')}
                    />
                ) : (
                    <p className='k-quiet'>{q.isPending ? '' : h.none}</p>
                )}
            </div>
        </section>
    )
}

function PauseDialog({cdn, open, onOpenChange}: {cdn: Cdn; open: boolean; onOpenChange: (o: boolean) => void}) {
    const queryClient = useQueryClient()
    const name = cdnLabel(cdn)
    const who = t.who(cdn.pools ?? [])
    const go = useMutation({
        mutationFn: () => pauseCdn(cdn.id, !cdn.paused),
        onSuccess: async () => {
            await machinesChanged(queryClient)
            toast({title: cdn.paused ? t.resumedToast(name) : t.pausedToast(name), tone: 'success'})
        },
        onError: notifyError,
    })
    return (
        <ConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            title={cdn.paused ? t.resumeTitle(name) : t.pauseTitle(name)}
            description={cdn.paused ? t.resumeText(who) : t.pauseText(who)}
            confirm={cdn.paused ? t.resumeConfirm : t.pauseConfirm}
            icon={cdn.paused ? Play : CloudOff}
            note={en.machine.toDraft}
            onConfirm={() => go.mutate()}
        />
    )
}

function DeleteDialog({cdn, open, onOpenChange}: {cdn: Cdn; open: boolean; onOpenChange: (o: boolean) => void}) {
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    const name = cdnLabel(cdn)
    const go = useMutation({
        mutationFn: () => deleteCdn(cdn.id),
        onSuccess: async () => {
            await navigate({to: '/cdns'})
            await machinesChanged(queryClient)
            toast({title: t.removed(name)})
        },
        onError: notifyError,
    })
    return (
        <ConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            title={t.removeTitle(name)}
            description={t.removeText}
            confirm={t.remove}
            icon={Trash2}
            danger
            size='md'
            onConfirm={() => go.mutate()}
        >
            <p className='k-dim'>{cdn.of_kind === 'relay' ? t.removeRelay(cdn.of) : t.removeServer(cdn.of)}</p>
        </ConfirmDialog>
    )
}
