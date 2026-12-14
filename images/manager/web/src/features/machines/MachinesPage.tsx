import {cn} from '@morze/ui'
import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {getRouteApi, Link, useNavigate} from '@tanstack/react-router'
import {AppWindow, ChevronRight, CircleArrowUp, LoaderCircle, Server} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {pct} from '@/features/cdns/model'
import {networkQuery} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {Card} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {EmptyState} from '@/shared/ui/EmptyState'
import {NoMatch, SearchField} from '@/shared/ui/Filters'
import {PageHeader} from '@/shared/ui/PageHeader'
import {MultiPicker} from '@/shared/ui/Picker'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {ThroughFigure} from '@/shared/ui/ThroughFigure'
import {Hint, Tip} from '@/shared/ui/Tip'

import {channelOf, kindLabel, machinesQuery, type Machine} from './api'
import {agoText, healthOf, needsAttention} from './health'
import {AddMachineDialog, useChoices} from './MachineEdit'
import {KIND_ICON} from '@/shared/ui/MachineTag'
import {updateOffer, type Offer} from './release'
import {TakeOverDialog, UpdateDialog, useTakeOverInstead} from './Tickets'

const t = en.machines
const c = t.columns

const KINDS = ['all', 'server', 'relay', 'canary', 'utility'] as const
type Kind = (typeof KINDS)[number]
type State = 'any' | 'attention' | 'update'

/** The list's filters, in the URL: back from a machine's page lands where it was. `group`: the groups shown,
 * comma-separated; none for every group. */
export type MachinesSearch = {kind?: Kind; q?: string; group?: string; attention?: true; update?: true}

export function readSearch(s: Record<string, unknown>): MachinesSearch {
    return {
        kind: KINDS.find((k) => k !== 'all' && k === s.kind),
        q: typeof s.q === 'string' && s.q ? s.q : undefined,
        group: typeof s.group === 'string' && s.group ? s.group : undefined,
        attention: s.attention === true || undefined,
        update: (s.update === true && s.attention !== true) || undefined,
    }
}

const route = getRouteApi('/_app/machines/')

/** A machine's row, with a server's or relay's cover apps, shown as slim rows under it. */
type Row = {machine: Machine; offer: Offer | null; apps?: Row[]}

type Column = {
    id: string
    label: string
    cell: (r: Row) => ReactNode
    /** What the column sorts by: null, a "—", last either way. */
    sort: (r: Row) => string | number | null
    left?: boolean
    /** What its header means, in a dotted tooltip. */
    tip?: ReactNode
}

const KIND_ORDER: Record<string, number> = {server: 0, relay: 1, canary: 2, client: 3, utility: 4}
const HEALTH_RANK = {bad: 0, warn: 1, info: 2, unknown: 3, ok: 4}
const muted = <span className='k-muted'>{t.none}</span>

/**
 * What a server's or relay's site lacks, beside its name: no cover app (the bundled page), or one installed by hand
 * the manager doesn't follow. Its followed apps are the rows under it.
 */
function coverMark({machine: m, apps}: Row) {
    const s = m.site
    if (s?.serves === 'pages' && !apps?.length)
        return (
            <Tip content={c.noCoverTip}>
                <StatusText
                    tone='warn'
                    icon
                    className='mp-mark'
                >
                    {c.noCover}
                </StatusText>
            </Tip>
        )
    if (s?.serves === 'app' && s.app && !apps?.some((a) => a.machine.product === s.app))
        return (
            <Tip content={c.notFollowedTip}>
                <span className='mp-mark k-muted'>{c.notFollowed(s.app)}</span>
            </Tip>
        )
    return null
}

const NAME: Column = {
    id: 'name',
    label: c.name,
    left: true,
    sort: ({machine: m}) => (m.kind === 'app' ? kindLabel(m) : m.name),
    cell: (r) => {
        const m = r.machine
        const Icon = KIND_ICON[m.kind] ?? Server
        return (
            <span className='mp-name'>
                <Icon className='k-icon' />
                <Link
                    to='/machines/$name'
                    params={{name: m.name}}
                    onClick={(e) => e.stopPropagation()}
                >
                    {m.kind === 'app' ? kindLabel(m) : m.name}
                </Link>
                {!m.live && <Tag tone='draft'>{t.draft}</Tag>}
                {m.removed && <Tag tone='draft'>{t.removed}</Tag>}
                {coverMark(r)}
            </span>
        )
    },
}

/** A cover app's host, in the Utilities tab. */
const HOST: Column = {
    id: 'host',
    label: c.host,
    left: true,
    sort: ({machine: m}) => m.host ?? '',
    cell: ({machine: m}) =>
        m.host ? (
            <Link
                to='/machines/$name'
                params={{name: m.host}}
                className='k-dim'
                onClick={(e) => e.stopPropagation()}
            >
                {m.host}
            </Link>
        ) : (
            muted
        ),
}

const KIND: Column = {
    id: 'kind',
    label: c.kind,
    left: true,
    sort: ({machine: m}) => KIND_ORDER[m.kind] ?? 9,
    cell: ({machine: m}) => <span className='k-dim'>{kindLabel(m)}</span>,
}

const GROUPS: Column = {
    id: 'groups',
    label: c.groups,
    left: true,
    sort: ({machine: m}) => m.groups.join(),
    cell: ({machine: m}) => (m.groups.length ? <span className='k-dim'>{m.groups.join(', ')}</span> : muted),
}

const HEALTH: Column = {
    id: 'health',
    label: c.health,
    left: true,
    sort: ({machine: m}) => HEALTH_RANK[healthOf(m).tone],
    cell: ({machine: m}) => {
        const h = healthOf(m)
        if (h.tone === 'ok') return h.word
        const text = (
            <StatusText
                tone={h.tone}
                icon={h.tone !== 'unknown'}
                dot={h.tone === 'unknown'}
            >
                {h.word}
            </StatusText>
        )
        return h.tip || h.detail ? <Tip content={h.tip ?? h.detail}>{text}</Tip> : text
    },
}

const SEEN: Column = {
    id: 'seen',
    label: c.seen,
    sort: ({machine: m}) => -(m.seen_at ?? 0),
    cell: ({machine: m}) => (m.seen_at ? <span className='k-dim'>{agoText(m.seen_at)}</span> : muted),
}

/**
 * Through over the last day, each row its own kind's: a server's or relay's canaries' readings of it, a canary's own of
 * every target; a client's "—". Its trend coloured by the row's health. The tip explains the kinds the tab shows.
 */
const through = (kind: Kind): Column => {
    const tips = c.throughTips
    const lines =
        kind === 'all' ? [tips.target, tips.canary, tips.client] : [kind === 'canary' ? tips.canary : tips.target]
    return {
        id: 'through',
        label: c.through,
        tip: (
            <span className='flex flex-col gap-1'>
                {lines.map((l) => (
                    <span key={l}>{l}</span>
                ))}
            </span>
        ),
        sort: ({machine: m}) => m.through ?? null,
        cell: ({machine: m}) => {
            const share = pct(m.through)
            if (share == null) return muted
            const tone = healthOf(m).tone
            return (
                <ThroughFigure
                    share={share}
                    trend={m.trend?.map((v) => pct(v))}
                    tone={tone === 'bad' || tone === 'warn' ? tone : undefined}
                />
            )
        },
    }
}

const code = (value?: string | null) => (value ? <Code value={value} /> : muted)

/** The columns a kind filter puts in Kind's place: its own. */
const BY_KIND: Record<Kind, Column[]> = {
    all: [KIND, GROUPS],
    server: [
        {...GROUPS, label: c.group},
        {
            id: 'domain',
            label: c.domain,
            left: true,
            sort: ({machine: m}) => m.server?.domain ?? '',
            cell: ({machine: m}) => code(m.server?.domain),
        },
    ],
    relay: [
        GROUPS,
        {
            id: 'entry',
            label: c.entry,
            left: true,
            sort: ({machine: m}) => m.relay?.entry_host ?? '',
            cell: ({machine: m}) => code(m.relay?.entry_host),
        },
    ],
    canary: [
        {
            id: 'watches',
            label: c.watches,
            left: true,
            sort: ({machine: m}) => (m.watches ?? []).join(' '),
            cell: ({machine: m}) => (m.watches?.length ? <span className='k-dim'>{m.watches.join(', ')}</span> : muted),
        },
    ],
    // Each utility's own kind, as more than one bundle takes it: Acme; a cover app, beside its host.
    utility: [
        {
            ...KIND,
            cell: ({machine: m}) => (
                <span className='k-dim'>{m.kind === 'app' ? en.forms.kinds.app : kindLabel(m)}</span>
            ),
        },
        HOST,
    ],
}

/**
 * A cover app's slim row under its host, by column: only what differs from its host. Its name on the host's tree,
 * "Cover app", its health when it isn't healthy, its release with Update; its groups, through and last seen are the
 * host's, so they stay blank.
 */
const SUB: Record<string, (r: Row, col: Column) => ReactNode> = {
    name: ({machine: m}) => (
        <span className='mp-tree'>
            <span
                className='mp-elbow'
                aria-hidden='true'
            />
            <AppWindow className='k-icon k-icon--sm' />
            <Link
                to='/machines/$name'
                params={{name: m.name}}
                onClick={(e) => e.stopPropagation()}
            >
                {kindLabel(m)}
            </Link>
            {!m.live && <Tag tone='draft'>{t.draft}</Tag>}
            {m.removed && <Tag tone='draft'>{t.removed}</Tag>}
        </span>
    ),
    kind: () => <span className='k-muted'>{c.coverApp}</span>,
    health: (r, col) => (healthOf(r.machine).tone === 'ok' ? null : col.cell(r)),
    release: (r, col) => col.cell(r),
}

type Sort = {id: string; desc: boolean} | null

const compare = (k: Column['sort']) => (a: Row, b: Row) => {
    const x = k(a)
    const y = k(b)
    return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
}

/** By the column picked, "—" last either way, then name; else by kind, then name. */
export function sorted(rows: Row[], columns: Column[], sort: Sort): Row[] {
    const key = sort && columns.find((col) => col.id === sort.id)?.sort
    const byName = compare(NAME.sort)
    if (!key || !sort) return [...rows].sort((a, b) => compare(KIND.sort)(a, b) || byName(a, b))
    const none = (r: Row) => Number(key(r) == null)
    const by = compare(key)
    return [...rows].sort((a, b) => none(a) - none(b) || (sort.desc ? by(b, a) : by(a, b)) || byName(a, b))
}

export function MachinesPage() {
    const all = useSuspenseQuery(machinesQuery).data
    // A cover app is its host's: a slim row under it, and its own in the Utilities tab.
    const machines = all.filter((m) => m.kind !== 'app')
    const channels = useQuery(networkQuery).data?.channels
    const choices = useChoices()
    const {from, instead} = useTakeOverInstead()
    const row = (m: Machine): Row => ({machine: m, offer: updateOffer(m, channels?.[channelOf(m)])})
    const apps = all.filter((m) => m.kind === 'app').map(row)
    const rows = machines.map((m) => ({...row(m), apps: apps.filter((a) => a.machine.host === m.name)}))
    const attention = all.filter(needsAttention).length
    const offers = [...rows, ...apps].flatMap((r) => (r.offer ? [r.offer.version] : []))
    const sep = <span className='k-sep'>·</span>
    return (
        <div>
            <PageHeader
                title={t.title}
                status={
                    machines.length > 0 && (
                        <>
                            <span>{t.count(machines.length)}</span>
                            {attention > 0 && (
                                <>
                                    {sep}
                                    <StatusText
                                        tone='warn'
                                        dot
                                    >
                                        {t.needYou(attention)}
                                    </StatusText>
                                </>
                            )}
                            {offers.length > 0 && (
                                <>
                                    {sep}
                                    <span>
                                        {new Set(offers).size === 1
                                            ? t.updateOn(offers[0] ?? '', offers.length)
                                            : t.updatesOn(offers.length)}
                                    </span>
                                </>
                            )}
                        </>
                    )
                }
                actions={
                    <>
                        <TakeOverDialog
                            key={from?.n}
                            choices={choices}
                            from={from}
                        />
                        <AddMachineDialog onTakeOver={instead} />
                    </>
                }
            />
            {machines.length === 0 ? (
                <Card>
                    <EmptyState
                        icon={Server}
                        title={t.empty}
                    >
                        {t.emptyDescription}
                    </EmptyState>
                </Card>
            ) : (
                <MachinesList
                    rows={rows}
                    apps={apps}
                />
            )}
        </div>
    )
}

function MachinesList({rows, apps}: {rows: Row[]; apps: Row[]}) {
    const search = route.useSearch()
    const navigate = route.useNavigate()
    const go = useNavigate()
    const set = (change: Partial<MachinesSearch>) =>
        void navigate({search: (s) => ({...s, ...change}), replace: true, resetScroll: false})
    const [sort, setSort] = useState<Sort>(null)
    const [updating, setUpdating] = useState<Row | null>(null)
    const kind = search.kind ?? 'all'
    const state: State = search.attention ? 'attention' : search.update ? 'update' : 'any'
    const groups = [...new Set(rows.flatMap((r) => r.machine.groups))].sort()
    const asked = search.group?.split(',').filter((g) => groups.includes(g)) ?? []
    // Every group unless the URL names some that exist; a machine shows if it carries any of them.
    const chosen = asked.length && groups.length > 1 ? asked : null
    const ofKind = (k: Kind) => [
        ...rows.filter((r) => k === 'all' || r.machine.kind === k),
        ...(k === 'utility' ? apps : []),
    ]
    // Utilities and cover apps carry no paths, so nothing reads them through.
    const columns = [
        NAME,
        ...BY_KIND[kind],
        HEALTH,
        ...(kind === 'utility' ? [] : [through(kind)]),
        release(setUpdating),
        SEEN,
    ]
    const q = search.q?.toLowerCase()
    // A host shows for its own match or one of its apps'; an app by its product's name or its host's.
    const own = (r: Row, s: State) => s === 'any' || (s === 'attention' ? needsAttention(r.machine) : !!r.offer)
    const inState = (r: Row, s: State) => own(r, s) || !!r.apps?.some((a) => own(a, s))
    const named = (r: Row) =>
        [
            r.machine.name,
            r.machine.kind === 'app' && kindLabel(r.machine),
            ...(r.apps ?? []).map((a) => kindLabel(a.machine)),
        ]
            .filter((n): n is string => !!n)
            .some((n) => n.toLowerCase().includes(q ?? ''))
    const shown = sorted(
        ofKind(kind).filter(
            (r) =>
                (!q || named(r)) &&
                (!chosen || (r.machine.kind === 'app' ? true : r.machine.groups.some((g) => chosen.includes(g)))) &&
                inState(r, state),
        ),
        columns,
        sort,
    )
    const count = (s: State) => ofKind(kind).filter((r) => inState(r, s)).length || undefined
    const toggle = (id: string) =>
        setSort((s) => (s?.id === id ? (s.desc ? null : {id, desc: true}) : {id, desc: false}))
    return (
        <>
            <div className='mp-toolbar mb-4'>
                <SegmentedControl
                    aria-label={c.kind}
                    value={kind}
                    onChange={(k) => {
                        setSort(null)
                        set({kind: k === 'all' ? undefined : k})
                    }}
                    options={KINDS.map((k) => ({value: k, label: t.tabs[k], count: ofKind(k).length}))}
                />
                <SegmentedControl
                    aria-label={t.state}
                    value={state}
                    onChange={(s) =>
                        set({attention: s === 'attention' || undefined, update: s === 'update' || undefined})
                    }
                    options={[
                        {value: 'any', label: t.states.any},
                        {value: 'attention', label: t.states.attention, count: count('attention')},
                        {value: 'update', label: t.states.update, count: count('update')},
                    ]}
                />
                <div className='mp-filters'>
                    {groups.length > 1 && (
                        <MultiPicker
                            aria-label={c.group}
                            all={t.allGroups}
                            value={chosen ?? groups}
                            onChange={(v) => set({group: v.length === groups.length ? undefined : v.join(',')})}
                            options={groups.map((g) => ({value: g}))}
                        />
                    )}
                    <SearchField
                        label={t.search}
                        value={search.q}
                        onChange={(q) => set({q})}
                    />
                </div>
            </div>
            <Card className='overflow-x-auto'>
                {shown.length ? (
                    <table className='mp-table mp-table--top'>
                        <thead>
                            <tr>
                                {columns.map((col) => {
                                    const button = (
                                        <button
                                            type='button'
                                            title={col.tip ? undefined : t.sortBy(col.label)}
                                            className={col.tip ? 'k-tip' : undefined}
                                            onClick={() => toggle(col.id)}
                                        >
                                            {col.label}
                                        </button>
                                    )
                                    return (
                                        <th
                                            key={col.id}
                                            scope='col'
                                            className={col.left ? 'is-left' : undefined}
                                            aria-sort={
                                                sort?.id === col.id
                                                    ? sort.desc
                                                        ? 'descending'
                                                        : 'ascending'
                                                    : undefined
                                            }
                                        >
                                            {col.tip ? <Hint content={col.tip}>{button}</Hint> : button}
                                        </th>
                                    )
                                })}
                                <th
                                    scope='col'
                                    aria-label={t.open}
                                />
                            </tr>
                        </thead>
                        <tbody>
                            {shown.flatMap((r) => {
                                const under = kind === 'utility' ? [] : (r.apps ?? [])
                                const open = (name: string) => () => void go({to: '/machines/$name', params: {name}})
                                return [
                                    <tr
                                        key={r.machine.name}
                                        className={cn('k-row--link', under.length > 0 && 'mp-host')}
                                        onClick={open(r.machine.name)}
                                    >
                                        {columns.map((col) => (
                                            <td
                                                key={col.id}
                                                className={col.left ? 'is-left' : undefined}
                                            >
                                                {col.cell(r)}
                                            </td>
                                        ))}
                                        <td className='k-muted'>
                                            <ChevronRight className='k-icon k-icon--sm' />
                                        </td>
                                    </tr>,
                                    ...under.map((a, i) => (
                                        <tr
                                            key={a.machine.name}
                                            className={cn(
                                                'k-row--link mp-sub',
                                                i === under.length - 1 && 'mp-sub--last',
                                            )}
                                            onClick={open(a.machine.name)}
                                        >
                                            {columns.map((col) => (
                                                <td
                                                    key={col.id}
                                                    className={col.left ? 'is-left' : undefined}
                                                >
                                                    {SUB[col.id]?.(a, col)}
                                                </td>
                                            ))}
                                            <td className='k-muted'>
                                                <ChevronRight className='k-icon k-icon--sm' />
                                            </td>
                                        </tr>
                                    )),
                                ]
                            })}
                        </tbody>
                    </table>
                ) : (
                    <NoMatch
                        title={t.noMatch}
                        onClear={() => set({q: undefined, group: undefined, attention: undefined, update: undefined})}
                    />
                )}
            </Card>
            {updating?.offer && (
                <UpdateDialog
                    machine={updating.machine}
                    offer={updating.offer}
                    onClose={() => setUpdating(null)}
                />
            )}
        </>
    )
}

/**
 * Its release; the one Update offers as an info tag, Update… on the row's hover; while its ticket runs, updating. None
 * once the draft removed it.
 */
const release = (onUpdate: (r: Row) => void): Column => ({
    id: 'release',
    label: c.release,
    left: true,
    sort: ({machine: m}) => m.release ?? '',
    cell: (r) => {
        const {machine: m, offer} = r
        const u = m.update
        if (m.removed) return muted
        if (u && (u.state === 'pending' || u.state === 'running'))
            return (
                <span className='k-status k-status--info'>
                    <LoaderCircle className='k-icon k-icon--sm k-icon--spin' />
                    {t.updating(u.version)}
                </span>
            )
        if (m.updating)
            return (
                <span className='mp-release'>
                    {m.release}
                    <Tag
                        tone='info'
                        title={t.updating(m.updating)}
                    >
                        <LoaderCircle className='k-icon k-icon--sm k-icon--spin' />
                        {m.updating}
                    </Tag>
                </span>
            )
        if (!m.release) return muted
        if (!offer) return m.release
        return (
            <span className='mp-release'>
                {m.release}
                <Tag
                    tone='info'
                    title={t.offerHint(offer.version, offer.from)}
                >
                    <CircleArrowUp className='k-icon k-icon--sm' />
                    {offer.version}
                </Tag>
                <button
                    type='button'
                    className='k-btn k-btn--link'
                    onClick={(e) => {
                        e.stopPropagation()
                        onUpdate(r)
                    }}
                >
                    {t.update}
                </button>
            </span>
        )
    },
})
