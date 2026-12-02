import {
    Badge,
    Button,
    Card,
    Empty,
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
    Input,
    PageHeader,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    Tabs,
    TabsList,
    TabsTrigger,
    Toggle,
} from '@morze/ui'
import {useSuspenseQuery} from '@tanstack/react-query'
import {getRouteApi, Link} from '@tanstack/react-router'
import {ArrowRight, Search, Server, TriangleAlert} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'

import {machinesQuery, type Machine} from './api'
import {CertDays, Chips, DocumentStatus, HealthWord, Hint, linkTone, StatusDot, TEXT} from './badges'
import {needsAttention, verdict, type Verdict} from './health'
import {AddMachineDialog, useChoices} from './MachineEdit'
import {TakeOverDialog} from './Tickets'

const t = en.machines
const c = t.columns

const KINDS = ['all', 'server', 'relay', 'canary'] as const
type Kind = (typeof KINDS)[number]

/** The list's tab and filters, in the URL: back from a machine's page lands where it was. */
export type MachinesSearch = {kind?: Kind; q?: string; group?: string; attention?: true}

export function readSearch(s: Record<string, unknown>): MachinesSearch {
    return {
        kind: KINDS.find((k) => k !== 'all' && k === s.kind),
        q: typeof s.q === 'string' && s.q ? s.q : undefined,
        group: typeof s.group === 'string' && s.group ? s.group : undefined,
        attention: s.attention === true || undefined,
    }
}

const route = getRouteApi('/_app/machines/')

type Column = {
    id: string
    label: string
    cell: (m: Machine) => ReactNode
    /** What the column sorts by; none, it doesn't. */
    sort?: (m: Machine) => string | number
    numeric?: boolean
}

const RANK: Record<Verdict, number> = {bad: 0, warn: 1, idle: 2, ok: 3}
const DOC_RANK: Record<Machine['document_state'], number> = {bad: 0, pending: 1, ok: 2}
const dim = (text: ReactNode) => <span className='text-xs text-(--mz-text-dim)'>{text}</span>
const none = <span className='text-(--mz-text-muted)'>{t.none}</span>

const NAME: Column = {
    id: 'name',
    label: c.name,
    sort: (m) => m.name,
    cell: (m) => (
        <span className='flex items-center gap-2.5'>
            <StatusDot machine={m} />
            <Link
                to='/machines/$name'
                params={{name: m.name}}
                className='font-medium whitespace-nowrap hover:text-(--mz-primary-text)'
            >
                {m.name}
            </Link>
            {!m.live && <Badge variant='outline'>{t.draft}</Badge>}
        </span>
    ),
}

const COMMON: Column[] = [
    {
        id: 'health',
        label: c.health,
        sort: (m) => RANK[verdict(m)],
        cell: (m) => (
            <HealthWord
                machine={m}
                seen
            />
        ),
    },
    {
        id: 'release',
        label: c.release,
        sort: (m) => m.release ?? '',
        cell: (m) => (
            <span className='flex flex-col gap-0.5 text-xs whitespace-nowrap'>
                <span className='font-mono'>{m.release ?? t.none}</span>
                {m.staged && m.staged !== m.release && (
                    <span className='flex items-center gap-1 text-(--mz-info-text)'>
                        <ArrowRight className='size-3' />
                        {t.staged(m.staged)}
                    </span>
                )}
            </span>
        ),
    },
    {
        id: 'document',
        label: c.document,
        sort: (m) => DOC_RANK[m.document_state],
        cell: (m) => (
            <DocumentStatus
                machine={m}
                short
            />
        ),
    },
]

const CERT: Column = {
    id: 'cert',
    label: c.cert,
    numeric: true,
    sort: (m) => m.cert_days ?? Infinity,
    cell: (m) => <CertDays days={m.cert_days} />,
}

/** The columns each kind's tab adds between the name and the common ones. */
const BY_KIND: Record<Kind, Column[]> = {
    all: [
        {id: 'kind', label: c.kind, sort: (m) => m.kind, cell: (m) => dim(en.forms.kinds[m.kind] ?? m.kind)},
        {id: 'groups', label: c.groups, sort: (m) => m.groups.join(), cell: (m) => dim(m.groups.join(', ') || t.none)},
    ],
    server: [
        {id: 'group', label: c.group, sort: (m) => m.groups.join(), cell: (m) => m.groups.join(', ')},
        {
            // Its exit beneath its domain: the address the sites devices visit see, by the name devices reach.
            id: 'domain',
            label: c.domain,
            sort: (m) => m.server?.domain ?? '',
            cell: (m) =>
                m.server?.domain ? (
                    <span className='flex flex-col gap-0.5 text-xs whitespace-nowrap'>
                        <span className='font-mono'>{m.server.domain}</span>
                        {m.server.exit && (
                            <Hint
                                hint={en.topology.exitHint}
                                className='w-fit text-(--mz-text-dim)'
                            >
                                {en.topology.exit(m.server.exit)}
                            </Hint>
                        )}
                    </span>
                ) : (
                    none
                ),
        },
        {
            id: 'transports',
            label: c.transports,
            cell: (m) => (
                <Chips
                    items={m.server?.serves ?? []}
                    max={2}
                />
            ),
        },
        CERT,
    ],
    relay: [
        {
            id: 'groups',
            label: c.groups,
            sort: (m) => m.groups.join(),
            cell: (m) => (
                <span className='flex gap-1'>
                    {(m.relay?.links ?? []).map((l) => {
                        const state = en.topology.states[l.state] ?? l.state
                        return (
                            <Hint
                                key={l.group}
                                hint={t.relayIn(l.group, state)}
                            >
                                <Badge
                                    variant={linkTone(l.state) ? 'soft' : 'outline'}
                                    tone={linkTone(l.state)}
                                >
                                    {l.group}
                                </Badge>
                            </Hint>
                        )
                    })}
                </span>
            ),
        },
        {
            id: 'entry',
            label: c.entry,
            sort: (m) => m.relay?.entry_host ?? '',
            cell: (m) => (m.relay?.entry_host ? <span className='font-mono text-xs'>{m.relay.entry_host}</span> : none),
        },
        {
            id: 'entries',
            label: c.entries,
            cell: (m) => (
                <Chips
                    items={m.relay?.entries ?? []}
                    max={2}
                />
            ),
        },
        CERT,
    ],
    canary: [
        {
            id: 'watches',
            label: c.watches,
            sort: (m) => (m.watches ?? []).join(' '),
            cell: (m) =>
                m.watches?.length ? (
                    <span className='flex flex-wrap gap-x-2'>
                        {m.watches.map((w) => (
                            <Link
                                key={w}
                                to='/machines/$name'
                                params={{name: w}}
                                className='text-(--mz-primary-text) hover:underline'
                            >
                                {w}
                            </Link>
                        ))}
                    </span>
                ) : (
                    none
                ),
        },
        {
            id: 'reading',
            label: c.reading,
            sort: (m) => m.reading_at ?? 0,
            cell: (m) =>
                dim(
                    <span className='whitespace-nowrap'>
                        {m.reading_at ? ago(m.reading_at, undefined, true) : t.none}
                    </span>,
                ),
        },
        {
            id: 'paths',
            label: c.paths,
            sort: (m) =>
                Object.values(m.readings ?? {})
                    .flatMap((r) => Object.values(r.paths ?? {}))
                    .filter((ok) => !ok).length,
            cell: (m) => {
                // A chip per target, <machine>@<group>: every path through, some, or none; plain while not read.
                const readings = Object.entries(m.readings ?? {})
                return readings.length ? (
                    <span className='flex flex-wrap gap-1'>
                        {readings.map(([key, r]) => {
                            const paths = Object.entries(r.paths ?? {})
                            const through = paths.filter(([, ok]) => ok).length
                            const tone = !through ? 'danger' : through < paths.length ? 'warning' : 'success'
                            return (
                                <Hint
                                    key={key}
                                    hint={
                                        paths
                                            .map(([path, ok]) => `${path}: ${ok ? t.through : t.blocked}`)
                                            .join(', ') || t.noReading
                                    }
                                >
                                    <Badge
                                        variant='soft'
                                        tone={paths.length ? tone : undefined}
                                        className='font-mono text-[11px]'
                                    >
                                        {key}
                                    </Badge>
                                </Hint>
                            )
                        })}
                    </span>
                ) : (
                    none
                )
            },
        },
    ],
}

type Sort = {id: string; desc: boolean} | null

function sorted(machines: Machine[], columns: Column[], sort: Sort): Machine[] {
    const key = sort && columns.find((col) => col.id === sort.id)?.sort
    if (!key || !sort) return machines
    const by = (a: Machine, b: Machine) => {
        const x = key(a)
        const y = key(b)
        return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
    }
    return [...machines].sort((a, b) => (sort.desc ? by(b, a) : by(a, b)))
}

export function MachinesPage() {
    const machines = useSuspenseQuery(machinesQuery).data
    const choices = useChoices()
    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
                description={t.description}
                actions={
                    <>
                        <TakeOverDialog choices={choices} />
                        <AddMachineDialog />
                    </>
                }
            />
            {machines.length === 0 ? (
                <Card>
                    <Empty>
                        <EmptyMedia>
                            <Server />
                        </EmptyMedia>
                        <EmptyTitle>{t.empty}</EmptyTitle>
                        <EmptyDescription>{t.emptyDescription}</EmptyDescription>
                    </Empty>
                </Card>
            ) : (
                <MachinesList machines={machines} />
            )}
        </div>
    )
}

function MachinesList({machines}: {machines: Machine[]}) {
    const search = route.useSearch()
    const navigate = route.useNavigate()
    const set = (change: Partial<MachinesSearch>) =>
        void navigate({search: (s) => ({...s, ...change}), replace: true, resetScroll: false})
    const [sort, setSort] = useState<Sort>(null)
    const kind = search.kind ?? 'all'
    const groups = [...new Set(machines.flatMap((m) => m.groups))].sort()
    const ofKind = (k: Kind) => machines.filter((m) => k === 'all' || m.kind === k)
    const columns = [NAME, ...BY_KIND[kind], ...COMMON]
    const q = search.q?.toLowerCase()
    const shown = sorted(
        ofKind(kind).filter(
            (m) =>
                (!q || m.name.includes(q)) &&
                (!search.group || m.groups.includes(search.group)) &&
                (!search.attention || needsAttention(m)),
        ),
        columns,
        sort,
    )
    const attention = ofKind(kind).filter(needsAttention).length
    const filtered = !!(search.q || search.group || search.attention)

    return (
        <div className='flex flex-col gap-3'>
            <div className='flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-(--mz-border)'>
                <Tabs
                    value={kind}
                    onValueChange={(k) => {
                        setSort(null)
                        set({kind: k === 'all' ? undefined : (k as Kind)})
                    }}
                >
                    <TabsList
                        variant='line'
                        className='w-auto border-b-0'
                    >
                        {KINDS.map((k) => (
                            <TabsTrigger
                                key={k}
                                value={k}
                                count={ofKind(k).length}
                            >
                                {t.tabs[k]}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
                <div className='ml-auto flex flex-wrap items-center gap-2 pb-2'>
                    <Input
                        inputSize='sm'
                        type='search'
                        className='w-44'
                        aria-label={t.search}
                        placeholder={t.search}
                        start={<Search />}
                        value={search.q ?? ''}
                        onChange={(e) => set({q: e.target.value || undefined})}
                    />
                    {groups.length > 1 && (
                        <select
                            aria-label={c.group}
                            className='mz-input mz-input--sm w-auto'
                            value={search.group ?? ''}
                            onChange={(e) => set({group: e.target.value || undefined})}
                        >
                            <option value=''>{t.allGroups}</option>
                            {groups.map((g) => (
                                <option
                                    key={g}
                                    value={g}
                                >
                                    {g}
                                </option>
                            ))}
                        </select>
                    )}
                    <Toggle
                        size='sm'
                        variant='outline'
                        tone='warning'
                        pressed={!!search.attention}
                        onPressedChange={(on) => set({attention: on || undefined})}
                    >
                        <TriangleAlert />
                        {t.attention}
                        <span className={`tabular-nums ${attention ? TEXT.warning : 'text-(--mz-text-dim)'}`}>
                            {attention}
                        </span>
                    </Toggle>
                </div>
            </div>
            <Card className='p-0'>
                <Table>
                    <TableHeader>
                        <TableRow>
                            {columns.map((col) => (
                                <TableHead
                                    key={col.id}
                                    pinned={col === NAME}
                                    numeric={col.numeric}
                                    sortable={!!col.sort}
                                    sorted={sort?.id === col.id ? (sort.desc ? 'desc' : 'asc') : false}
                                    sortLabel={t.sortBy(col.label)}
                                    onSort={() =>
                                        setSort(
                                            sort?.id !== col.id
                                                ? {id: col.id, desc: false}
                                                : sort.desc
                                                  ? null
                                                  : {id: col.id, desc: true},
                                        )
                                    }
                                >
                                    {col.label}
                                </TableHead>
                            ))}
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {shown.map((m) => (
                            <TableRow key={m.name}>
                                {columns.map((col) => (
                                    <TableCell
                                        key={col.id}
                                        pinned={col === NAME}
                                        numeric={col.numeric}
                                    >
                                        {col.cell(m)}
                                    </TableCell>
                                ))}
                            </TableRow>
                        ))}
                        {shown.length === 0 && (
                            <TableRow>
                                <TableCell
                                    colSpan={columns.length}
                                    className='py-8 text-center text-sm text-(--mz-text-dim)'
                                >
                                    {t.noMatch}{' '}
                                    {filtered && (
                                        <Button
                                            variant='link'
                                            size='sm'
                                            onClick={() => set({q: undefined, group: undefined, attention: undefined})}
                                        >
                                            {t.clear}
                                        </Button>
                                    )}
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </Card>
        </div>
    )
}
