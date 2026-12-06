import {cn, DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {
    Check,
    ChevronDown,
    Cloud,
    CloudOff,
    Info,
    ListChecks,
    MoveRight,
    Play,
    Settings as Gear,
    Trash2,
} from 'lucide-react'
import {useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {machinesQuery} from '@/features/machines/api'
import {agoParts, agoText} from '@/features/machines/health'
import {Sections, Toolbar, type Item} from '@/features/machines/History'
import {
    change,
    coarser,
    halves,
    readingsIn,
    SHARE_STEP,
    shareOf,
    throughSteps,
    type Span,
} from '@/features/machines/history'
import {MetricDetailDialog} from '@/features/machines/MetricDetail'
import {machinesChanged} from '@/features/machines/MachineEdit'
import {StatusLine} from '@/features/machines/MachinePage'
import {MachineLink} from '@/features/machines/Overview'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {EmptyState} from '@/shared/ui/EmptyState'
import {KeyValueList} from '@/shared/ui/KeyValueList'
import {KpiTile} from '@/shared/ui/KpiTile'
import {LatencyCell} from '@/shared/ui/LatencyCell'
import {MenuContent, MenuItem, MenuSeparator} from '@/shared/ui/Menu'
import {PageHeader} from '@/shared/ui/PageHeader'
import {Sparkline} from '@/shared/ui/Sparkline'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {Tabs} from '@/shared/ui/Tabs'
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

/** A CDN's page, read-only: its figures, hosts, canaries' readings, its history; edits behind Settings and Actions. */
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

type Tab = 'overview' | 'history'

/** Laid out as a machine's page: its header, its tiles, then Overview and History. */
function CdnView({cdn}: {cdn: Cdn}) {
    const [open, setOpen] = useState<Open>(null)
    const [shown, setShown] = useState<Cdn>(cdn)
    const [tab, setTab] = useState<Tab>('overview')
    const machines = useQuery(machinesQuery).data ?? []
    const only = !!machines.find((m) => m.name === cdn.of)?.relay?.cdn_only
    const sep = <span className='k-sep'>·</span>
    const close = () => setOpen(null)
    // Who reads it: the canaries watching its machine, and any that read it before.
    const watchers = [
        ...new Set([
            ...machines.filter((m) => m.watches?.includes(cdn.of)).map((m) => m.name),
            ...(cdn.seen ?? []).map((x) => x.canary),
        ]),
    ].sort()
    const tabs = [
        {value: 'overview' as const, label: p.tabs.overview},
        {value: 'history' as const, label: p.tabs.history},
    ]
    return (
        <div>
            <PageHeader
                icon={Cloud}
                title={
                    <>
                        {cdnLabel(cdn)} <Tag>{t.kinds[cdn.kind]}</Tag>
                        {cdn.paused && <Tag tone='warn'>{t.paused}</Tag>}
                        {!cdn.live && <Tag tone='draft'>{t.draft}</Tag>}
                    </>
                }
                status={
                    <StatusLine
                        head={
                            <>
                                {p.inFront} <MachineLink name={cdn.of} />
                                {only && (
                                    <>
                                        {sep}
                                        <Tip content={t.cdnOnlyTip}>{t.cdnOnly}</Tip>
                                    </>
                                )}
                                {/* Its share through is the first tile's; a state with no share, here. */}
                                {cdn.through == null && (
                                    <>
                                        {sep}
                                        <CdnState cdn={cdn} />
                                    </>
                                )}
                            </>
                        }
                        wrong={(cdn.warnings ?? []).map((line) => ({tone: 'warn', line}))}
                    />
                }
                actions={
                    <Actions
                        cdn={cdn}
                        onOpen={setOpen}
                    />
                }
            />
            <Tiles cdn={cdn} />
            <Tabs
                aria-label={p.label}
                className='mp-tabs'
                value={tab}
                onChange={setTab}
                tabs={tabs}
            />
            <div
                role='tabpanel'
                aria-label={tabs.find((x) => x.value === tab)?.label}
                className='mp-body'
            >
                {tab === 'overview' && (
                    <div className='mp-stack'>
                        {(cdn.state === 'planned' || cdn.state === 'trial') && (
                            <Setup
                                cdn={cdn}
                                onChecklist={() => setOpen('checklist')}
                            />
                        )}
                        <Hosts cdn={cdn} />
                    </div>
                )}
                {tab === 'history' && (
                    <CdnHistory
                        cdn={cdn}
                        watchers={watchers}
                    />
                )}
            </div>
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
                            values={throughSteps(halves(hist, 'day').current)}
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

/**
 * Its hosts as a machine's Overview reads its paths: a row per host, its share through and each canary's newest
 * reading of it, a muted check through, a red dash and why not; then a door's port and edges.
 */
function Hosts({cdn}: {cdn: Cdn}) {
    const seen = cdn.seen ?? []
    const readers = [...new Set(seen.map((s) => `${s.canary} · ${s.group}`))].sort()
    const reading = (host: string, reader: string) =>
        seen.find((s) => s.host === host && `${s.canary} · ${s.group}` === reader)
    return (
        <Card
            title={p.hosts}
            meta={p.hostsMeta}
        >
            {cdn.hosts.length ? (
                <table className='k-matrix mp-matrix mt-0'>
                    <thead>
                        <tr>
                            <th scope='col'>{p.host}</th>
                            <th scope='col'>{p.tiles.through}</th>
                            {readers.map((r, i) => (
                                <th
                                    key={r}
                                    scope='col'
                                    className={i === 0 ? 'mp-sep' : undefined}
                                >
                                    {r}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {cdn.hosts.map((x) => (
                            <tr key={x.host}>
                                <th
                                    scope='row'
                                    className='is-left'
                                >
                                    <span className='mp-matrix__target'>
                                        <Cloud className='k-icon k-icon--sm' />
                                        <Code value={x.host} />
                                        {x.path && (
                                            <span className='k-row__meta'>
                                                <Tip content={p.gatewayPathTip}>{p.gatewayPath}</Tip>
                                            </span>
                                        )}
                                        {x.extra && (
                                            <span className='k-row__meta'>
                                                <Tip content={JSON.stringify(x.extra)}>{p.extra}</Tip>
                                            </span>
                                        )}
                                    </span>
                                </th>
                                <td>
                                    <Share cdn={{...x, line: cdn.line}} />
                                </td>
                                {readers.map((r, i) => {
                                    const s = reading(x.host, r)
                                    const cls = i === 0 ? 'mp-sep' : undefined
                                    const at = s?.at ? ` · ${agoText(s.at)}` : ''
                                    return !s ? (
                                        <td
                                            key={r}
                                            className={cn('k-muted', cls)}
                                        >
                                            –
                                        </td>
                                    ) : s.through ? (
                                        <td
                                            key={r}
                                            className={cn('mp-ok', cls)}
                                        >
                                            <Tip content={`${p.through}${at}`}>
                                                <Check
                                                    className='k-icon'
                                                    aria-label={`${p.through}${at}`}
                                                />
                                            </Tip>
                                        </td>
                                    ) : (
                                        <LatencyCell
                                            key={r}
                                            className={cls}
                                            failed={`${en.machines.cdnWhy[s.why ?? 'unreachable']}${at}`}
                                        />
                                    )
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            ) : (
                <div className='k-card__body k-dim'>{t.hostsDoor}</div>
            )}
            {!seen.length && (
                <div className='k-card__body k-dim'>{cdn.state === 'unchecked' && cdn.why ? cdn.why : p.noReading}</div>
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

/** A host's share through under its column's title: the figure alone, its tone and tip; a state with no share in words. */
function Share({cdn}: {cdn: Parameters<typeof CdnState>[0]['cdn']}) {
    const s = stateOf(cdn)
    const share = pct(cdn.through)
    if (share == null || s.tone === 'muted') return <CdnState cdn={cdn} />
    const text = (
        <StatusText
            tone={s.tone}
            dot={s.tone === 'ok'}
        >
            {share} %
        </StatusText>
    )
    return s.tip ? <Tip content={s.tip}>{text}</Tip> : text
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

/**
 * As a machine's History tab: the range and whose readings, then a card per host read in it, its share through, its
 * change and its trend; a card opens every host's chart. Canaries read a host up or down, no latency.
 */
function CdnHistory({cdn, watchers}: {cdn: Cdn; watchers: string[]}) {
    const [span, setSpan] = useState<Span>('day')
    const [canary, setCanary] = useState('')
    const [open, setOpen] = useState<string | null>(null)
    const q = useQuery(cdnHistoryQuery(cdn.id, span, canary || undefined))
    const parts = q.data && halves(q.data, span)
    const trend = parts && coarser(parts.current, SHARE_STEP[span])
    const items =
        parts && trend
            ? cdn.hosts.flatMap(({host}): Item[] => {
                  const series = `cdn/${host.toLowerCase()}`
                  const points = parts.current.series[series]
                  if (!points) return []
                  const share = shareOf(points)
                  return [
                      {
                          family: 'cdn',
                          id: `cdn:${host.toLowerCase()}`,
                          title: host,
                          value: share,
                          unit: h.units.through,
                          delta: change(share, shareOf(parts.previous.series[series] ?? [])),
                          deltaUnit: '',
                          series: throughSteps(trend, [series]),
                          foot: h.cdnFoot,
                          readings: readingsIn(parts.current, series),
                          tone: share != null && share < cdn.line ? 'bad' : undefined,
                      },
                  ]
              })
            : null
    return (
        <div>
            <div className='mp-toolbar'>
                <Toolbar
                    span={span}
                    onSpan={setSpan}
                    canary={canary}
                    all={p.allCanaries}
                    watchers={watchers}
                    onCanary={setCanary}
                />
            </div>
            <Sections
                q={q}
                span={span}
                sections={[
                    {
                        key: 'hosts',
                        title: p.hosts,
                        meta: watchers.length ? p.hostsBy(canary) : undefined,
                        items,
                        empty: watchers.length ? h.none : h.unwatched,
                    },
                ]}
                onOpen={(c) => setOpen(c.id)}
            />
            {open && (
                <MetricDetailDialog
                    cdn={cdn}
                    watchers={watchers}
                    family='cdn'
                    id={open}
                    span={span}
                    stat='p50'
                    canary={canary}
                    onClose={() => setOpen(null)}
                />
            )}
        </div>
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
            note={
                <>
                    <Info className='k-icon k-icon--sm' />
                    {en.machine.toDraft}
                </>
            }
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
