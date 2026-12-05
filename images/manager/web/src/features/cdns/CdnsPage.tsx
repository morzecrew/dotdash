import {cn} from '@morze/ui'
import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {getRouteApi, Link, useNavigate} from '@tanstack/react-router'
import {ChevronRight, Cloud, Plus} from 'lucide-react'
import {useState} from 'react'

import {machinesQuery, type Machine} from '@/features/machines/api'
import {halves, throughSteps} from '@/features/machines/history'
import {MachineLink} from '@/features/machines/Overview'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card, CardHeader, Row, RowList} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {EmptyState} from '@/shared/ui/EmptyState'
import {NoMatch, SearchField} from '@/shared/ui/Filters'
import {PageHeader} from '@/shared/ui/PageHeader'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'
import {Sparkline} from '@/shared/ui/Sparkline'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {Hint, Tip} from '@/shared/ui/Tip'

import {cdnHistoryQuery, cdnsQuery, unclaimedQuery, type Cdn, type Unclaimed} from './api'
import {AddCdnDialog, type AddStart} from './CdnDialogs'
import {cdnLabel, countParts, failing, lastReading, origins, pct, stateOf} from './model'

const t = en.cdns
const c = t.cols
const m = en.machines

/** The list's filters, in the URL, as the Machines page's: back from a CDN's page lands where it was. */
export type CdnsSearch = {q?: string; attention?: true}

export function readSearch(s: Record<string, unknown>): CdnsSearch {
    return {q: typeof s.q === 'string' && s.q ? s.q : undefined, attention: s.attention === true || undefined}
}

const route = getRouteApi('/_app/cdns/')

export function CdnsPage() {
    const cdns = useSuspenseQuery(cdnsQuery).data
    const unclaimed = useQuery(unclaimedQuery).data ?? []
    const machines = useQuery(machinesQuery).data ?? []
    const [adding, setAdding] = useState<AddStart | null>(null)
    const sep = <span className='k-sep'>·</span>
    const parts = countParts(cdns)
    return (
        <div>
            <PageHeader
                title={t.title}
                status={
                    cdns.length > 0 &&
                    parts.map((p, i) => (
                        <span key={p}>
                            {i > 0 && sep}
                            {i === 1 && cdns.some(failing) ? (
                                <StatusText
                                    tone='bad'
                                    dot
                                >
                                    {p}
                                </StatusText>
                            ) : (
                                p
                            )}
                        </span>
                    ))
                }
                actions={
                    <Button
                        variant='primary'
                        onClick={() => setAdding({})}
                    >
                        <Plus className='k-icon' />
                        {t.add}
                    </Button>
                }
            />
            {cdns.length === 0 ? (
                <Empty
                    machines={machines}
                    onAdd={setAdding}
                    unclaimed={unclaimed.length > 0}
                />
            ) : (
                <CdnTable
                    cdns={cdns}
                    machines={machines}
                />
            )}
            {unclaimed.length > 0 && (
                <NotInACdn
                    hosts={unclaimed}
                    onMake={setAdding}
                />
            )}
            {adding && (
                <AddCdnDialog
                    start={adding}
                    unclaimed={unclaimed}
                    onClose={() => setAdding(null)}
                />
            )}
        </div>
    )
}

/** No CDN yet: what one is, and each kind as a button, the only place a kind comes picked. */
function Empty({machines, onAdd, unclaimed}: {machines: Machine[]; onAdd: (s: AddStart) => void; unclaimed: boolean}) {
    const can = origins(machines, 'site').some((o) => !o.why)
    const kind = (k: 'site' | 'door') => {
        const button = (
            <Button
                disabled={!can}
                onClick={() => onAdd({kind: k})}
            >
                {t.kinds[k]}
            </Button>
        )
        return can ? (
            button
        ) : (
            <Hint
                key={k}
                content={t.emptyNoSite}
            >
                <span tabIndex={0}>{button}</span>
            </Hint>
        )
    }
    return (
        <Card>
            <EmptyState
                icon={Cloud}
                title={t.empty}
                actions={
                    <>
                        {kind('site')}
                        {kind('door')}
                    </>
                }
            >
                {t.emptyText}
                {!unclaimed && (
                    <>
                        <br />
                        <span className='k-muted'>{t.emptyHosts}</span>
                    </>
                )}
            </EmptyState>
        </Card>
    )
}

/**
 * Every CDN in a table, behind the Machines page's toolbar: Needs you (attention: down, off, below its line, or not
 * checked for what the operator can fix), and a filter by name or any host.
 */
function CdnTable({cdns, machines}: {cdns: Cdn[]; machines: Machine[]}) {
    const search = route.useSearch()
    const navigate = route.useNavigate()
    const set = (change: Partial<CdnsSearch>) =>
        void navigate({search: (s) => ({...s, ...change}), replace: true, resetScroll: false})
    const go = useNavigate()
    const line = cdns[0]?.line ?? 80
    const only = new Set(machines.filter((x) => x.relay?.cdn_only).map((x) => x.name))
    const q = search.q?.toLowerCase()
    const shown = cdns.filter(
        (cdn) =>
            (!search.attention || cdn.attention) &&
            (!q || [cdn.name ?? '', ...cdn.hosts.map((x) => x.host)].some((w) => w.toLowerCase().includes(q))),
    )
    const needYou = cdns.filter((cdn) => cdn.attention).length
    return (
        <>
            <div className='mp-toolbar mb-4'>
                <SegmentedControl
                    aria-label={m.state}
                    value={search.attention ? 'attention' : 'any'}
                    onChange={(s) => set({attention: s === 'attention' || undefined})}
                    options={[
                        {value: 'any', label: m.states.any},
                        {value: 'attention', label: m.states.attention, count: needYou || undefined},
                    ]}
                />
                <div className='mp-filters'>
                    <SearchField
                        label={t.search}
                        value={search.q}
                        onChange={(x) => set({q: x})}
                        className='w-60'
                    />
                </div>
            </div>
            <Card className='overflow-x-auto'>
                {shown.length ? (
                    <CdnRows
                        cdns={shown}
                        line={line}
                        only={only}
                        onOpen={(id) => void go({to: '/cdns/$id', params: {id}})}
                    />
                ) : (
                    <NoMatch
                        title={t.noMatch}
                        onClear={() => set({q: undefined, attention: undefined})}
                    />
                )}
            </Card>
        </>
    )
}

function CdnRows({
    cdns,
    line,
    only,
    onOpen,
}: {
    cdns: Cdn[]
    line: number
    only: Set<string>
    onOpen: (id: string) => void
}) {
    return (
        <table className='mp-table mp-table--top'>
            <thead>
                <tr>
                    <th scope='col'>{c.name}</th>
                    <th
                        scope='col'
                        className='is-left'
                    >
                        {c.kind}
                    </th>
                    <th
                        scope='col'
                        className='is-left'
                    >
                        {c.of}
                    </th>
                    <th scope='col'>{c.hosts}</th>
                    <th scope='col'>
                        <Tip content={t.tips.through(line)}>{c.through}</Tip>
                    </th>
                    <th
                        scope='col'
                        className='is-left'
                    >
                        {c.reading}
                    </th>
                    <th
                        scope='col'
                        className='is-left'
                    >
                        <Tip content={t.tips.pools}>{c.pools}</Tip>
                    </th>
                    <th
                        scope='col'
                        aria-label={en.machines.open}
                    />
                </tr>
            </thead>
            <tbody>
                {cdns.map((cdn) => {
                    const read = lastReading(cdn.seen)
                    return (
                        <tr
                            key={cdn.id}
                            className='k-row--link'
                            onClick={() => onOpen(cdn.id)}
                        >
                            <td>
                                <CdnName cdn={cdn} />
                            </td>
                            <td className='is-left'>
                                <Tag tone='ghost'>{t.kinds[cdn.kind]}</Tag>
                            </td>
                            <td className='is-left'>
                                <span onClick={(e) => e.stopPropagation()}>
                                    <MachineLink name={cdn.of} />
                                </span>
                                {only.has(cdn.of) && (
                                    <span className='k-dim'>
                                        {' '}
                                        · <Tip content={t.cdnOnlyTip}>{t.cdnOnly}</Tip>
                                    </span>
                                )}
                            </td>
                            <td>
                                {cdn.hosts.length ? (
                                    <Tip content={cdn.hosts.map((h) => h.host).join(', ')}>{cdn.hosts.length}</Tip>
                                ) : (
                                    <span className='k-muted'>{t.noHosts}</span>
                                )}
                            </td>
                            <td>
                                <Through cdn={cdn} />
                            </td>
                            <td className='is-left'>
                                {read ? (
                                    <span className={read.bad ? 'k-status--bad' : 'k-dim'}>{read.text}</span>
                                ) : (
                                    <span className='k-muted'>{en.common.none}</span>
                                )}
                            </td>
                            <td className='is-left'>
                                {cdn.pools?.length ? (
                                    <span className='k-dim'>{cdn.pools.join(', ')}</span>
                                ) : (
                                    <Tip content={t.everyDevice}>
                                        <span className='k-muted'>–</span>
                                    </Tip>
                                )}
                            </td>
                            <td className='k-muted'>
                                <ChevronRight className='k-icon k-icon--sm' />
                            </td>
                        </tr>
                    )
                })}
            </tbody>
        </table>
    )
}

/** Its name with a cloud, else its domain, dimmed; a draft one says so. */
function CdnName({cdn}: {cdn: Cdn}) {
    return (
        <span className='mp-name'>
            <Cloud className='k-icon' />
            <Link
                to='/cdns/$id'
                params={{id: cdn.id}}
                className={cn(!cdn.name && 'k-dim')}
                onClick={(e) => e.stopPropagation()}
            >
                {cdnLabel(cdn)}
            </Link>
            {!cdn.live && <Tag tone='draft'>{t.draft}</Tag>}
        </span>
    )
}

/** Its state in a word, why in the tip: "not checked", "in trial", "through 61 %" in red under its line. */
export function CdnState({cdn}: {cdn: Pick<Cdn, 'state' | 'why' | 'through' | 'line'>}) {
    const s = stateOf(cdn)
    const text =
        s.tone === 'muted' ? (
            <span className='k-muted'>{s.word}</span>
        ) : (
            <StatusText
                tone={s.tone}
                dot={s.tone === 'ok'}
            >
                {s.word}
            </StatusText>
        )
    return s.tip ? <Tip content={s.tip}>{text}</Tip> : text
}

/** Through over the last day: a sparkline, faded under, red under its line, and the figure; or its state. */
function Through({cdn}: {cdn: Cdn}) {
    const share = pct(cdn.through)
    const h = useQuery({...cdnHistoryQuery(cdn.id, 'day'), enabled: share != null}).data
    if (share == null) return <CdnState cdn={cdn} />
    const bad = share < cdn.line
    return (
        <span className='cd-through'>
            {h && (
                <Sparkline
                    values={throughSteps(halves(h, 'day').current)}
                    tone={bad ? 'bad' : undefined}
                    threshold={cdn.line}
                />
            )}
            <span className={bad ? 'k-status--bad' : undefined}>
                <span className='k-t-figure'>{share}</span>
                <span className='k-unit'>%</span>
            </span>
        </span>
    )
}

/** The hosts relays report that no CDN holds: each one's Make it a CDN opens the Add dialog with it picked. */
function NotInACdn({hosts, onMake}: {hosts: Unclaimed[]; onMake: (s: AddStart) => void}) {
    return (
        <section
            className='k-card mt-4'
            aria-label={t.unclaimed}
        >
            <CardHeader
                title={t.unclaimed}
                meta={t.unclaimedMeta}
            />
            <RowList>
                {hosts.map((h) => (
                    <Row
                        key={h.host}
                        icon={Cloud}
                        title={<Code value={h.host} />}
                        meta={t.reportedBy(h.of, t.kinds[h.kind] ?? h.kind)}
                        end={
                            <Button
                                size='sm'
                                onClick={() => onMake({kind: h.kind, of: h.of, host: h.host})}
                            >
                                {t.makeIt}
                            </Button>
                        }
                    />
                ))}
            </RowList>
        </section>
    )
}
