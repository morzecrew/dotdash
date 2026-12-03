import {
    Card,
    Empty,
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
    InfoTip,
    Input,
    PageHeader,
    ToggleGroup,
    ToggleGroupItem,
} from '@morze/ui'
import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    Background,
    BackgroundVariant,
    Controls,
    Handle,
    Panel,
    Position,
    ReactFlow,
    type Edge,
    type Node,
    type NodeProps,
} from '@xyflow/react'
import {ArrowRight, Boxes, Eye, Network, RadioTower, Search, Server, Waypoints, X} from 'lucide-react'
import {useMemo, useState, type ReactNode} from 'react'

import {machinesQuery, type Machine} from '@/features/machines/api'
import {CERT_WARN, verdict} from '@/features/machines/health'
import type {Schemas} from '@/shared/api/client'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {KeyValue, KeyValueList} from '@/shared/ui/KeyValue'
import {Dot, STATUS_TEXT, StatusText, type StatusTone} from '@/shared/ui/status'

import {topologyQuery, type Topology} from './api'
import {buildGraph, chainOf, type EdgeState, type GraphNode, type Positioned} from './graph'

const t = en.topology

type Look = {stroke: string; dash?: string; animated?: boolean}
const ABSENT: Look = {stroke: 'var(--mz-text-muted)', dash: '2 5'}
/** Each edge state's colour and dash: live solid green, down and refused red, starting moving, no word grey. */
const EDGE: Record<string, Look> = {
    live: {stroke: 'var(--mz-success)'},
    down: {stroke: 'var(--mz-danger)'},
    refused: {stroke: 'var(--mz-danger)', dash: '6 4'},
    starting: {stroke: 'var(--mz-info)', animated: true},
    absent: ABSENT,
    via: {stroke: 'var(--mz-primary)', dash: '8 4'},
    serves: {stroke: 'var(--mz-border-strong)'},
    watch: {stroke: 'var(--mz-text-muted)', dash: '1 4'},
    up: {stroke: 'var(--mz-success)', dash: '3 3'},
    gone: {stroke: 'var(--mz-danger)', dash: '3 3'},
}
const edgeStyle = (state: EdgeState) => EDGE[state] ?? ABSENT

/** A relay's word on a group, as a state's tone. */
const LINK: Record<string, StatusTone> = {live: 'ok', down: 'bad', refused: 'bad', starting: 'info'}
const linkTone = (state: string): StatusTone => LINK[state] ?? 'idle'

const ICON: Record<GraphNode['kind'], ReactNode> = {
    relay: <RadioTower />,
    group: <Boxes />,
    server: <Server />,
    canary: <Eye />,
    upstream: <Waypoints />,
}

type Machines = Map<string, Machine>

const nameOf = (n: GraphNode) =>
    n.kind === 'relay' ? n.relay.name : n.kind === 'server' ? n.server.name : n.kind === 'upstream' ? n.tag : n.name

/** The fastest leg a relay holds to any server: the one its balancer takes. */
function fastest(links: Schemas['GroupLink'][]): number | null {
    const ms = links.flatMap((l) => Object.values(l.ms ?? {}))
    return ms.length ? Math.min(...ms) : null
}

const ratioTone = (some: number, of: number): StatusTone => (!of ? 'idle' : some === of ? 'ok' : some ? 'warn' : 'bad')

/** A machine's dot: its own verdict once the fleet's rows are read, else what the topology alone says. */
function toneOf(n: GraphNode, machines: Machines, t: Topology): StatusTone {
    if (n.kind === 'upstream') return n.upstream.alive ? 'ok' : 'bad'
    if (n.kind === 'group') {
        const links = t.relays.flatMap((r) => r.links.filter((l) => l.group === n.name))
        return ratioTone(links.filter((l) => l.state === 'live').length, links.length)
    }
    const m = machines.get(nameOf(n))
    if (m) return verdict(m)
    if (n.kind === 'canary') return 'idle'
    const node = n.kind === 'relay' ? n.relay : n.server
    return node.burnt ? 'bad' : node.facts ? 'ok' : 'idle'
}

/** The one figure a pill shows: what is wrong first, else its most telling number. */
function metricOf(n: GraphNode): {text: string; bad?: boolean} | null {
    if (n.kind === 'relay') {
        if (n.relay.burnt) return {text: t.burnt, bad: true}
        if (!n.relay.facts) return {text: t.waiting}
        const ms = fastest(n.relay.links)
        return ms == null ? null : {text: t.ms(ms)}
    }
    if (n.kind === 'server') {
        if (n.server.burnt) return {text: t.burnt, bad: true}
        if (!n.server.facts) return {text: t.waiting}
        const ups = Object.values(n.server.upstreams ?? {})
        const up = ups.filter((u) => u.alive).length
        return ups.length ? {text: t.up(up, ups.length), bad: up < ups.length} : null
    }
    if (n.kind === 'canary') return {text: t.watches(n.watches.length)}
    if (n.kind === 'upstream')
        return n.upstream.alive
            ? n.upstream.delay_ms != null
                ? {text: t.ms(n.upstream.delay_ms)}
                : null
            : {text: t.down, bad: true}
    return null
}

type Data = Positioned & {tone: StatusTone; dim: boolean; selected: boolean; onSelect: () => void}
type TopologyNode = Node<Data & Record<string, unknown>, 'pill'>

function Pill({data}: NodeProps<TopologyNode>) {
    const metric = metricOf(data)
    return (
        <div className={`h-full w-full transition-opacity ${data.dim ? 'opacity-30' : ''}`}>
            <Handle
                type='target'
                position={Position.Left}
                className='border-0! bg-transparent!'
            />
            <button
                type='button'
                onClick={data.onSelect}
                aria-pressed={data.selected}
                aria-label={`${t.kinds[data.kind]} ${nameOf(data)}`}
                // xyflow takes pointer events off a node that is neither draggable nor selectable: the pill takes them back.
                className={`pointer-events-auto flex h-full w-full items-center gap-2 rounded-full border bg-(--mz-elevated) px-3 text-left text-sm shadow-sm transition hover:border-(--mz-border-strong) focus-visible:ring-2 focus-visible:ring-(--mz-primary) focus-visible:outline-none ${
                    data.selected ? 'border-(--mz-primary) ring-2 ring-(--mz-primary)/30' : 'border-(--mz-border)'
                }`}
            >
                <span className='text-(--mz-text-dim) [&>svg]:size-4'>{ICON[data.kind]}</span>
                <span className='min-w-0 flex-1 truncate font-medium'>{nameOf(data)}</span>
                <Dot tone={data.tone} />
                {metric && (
                    <span
                        className={`shrink-0 text-xs tabular-nums ${metric.bad ? 'text-(--mz-danger-text)' : 'text-(--mz-text-dim)'}`}
                    >
                        {metric.text}
                    </span>
                )}
            </button>
            <Handle
                type='source'
                position={Position.Right}
                className='border-0! bg-transparent!'
            />
        </div>
    )
}

const NODE_TYPES = {pill: Pill}

/**
 * Room around the graph, in pixels (xyflow reads a bare number as pixels): below, the height of the legend's and the
 * controls' row, so neither covers a node; and no closer than life size, so three nodes don't fill the pane.
 */
const FIT = {padding: {top: 32, right: 40, bottom: 56, left: 40}, maxZoom: 1}

function Legend() {
    return (
        <Panel position='bottom-left'>
            <div
                role='group'
                aria-label={t.legend}
                className='mz-panel flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2.5 py-1 text-[11px] text-(--mz-text-dim)'
            >
                {['live', 'down', 'refused', 'starting', 'absent', 'via'].map((state) => (
                    <span
                        key={state}
                        className='flex items-center gap-1.5'
                    >
                        <svg
                            width='18'
                            height='6'
                            aria-hidden
                        >
                            <line
                                x1='0'
                                y1='3'
                                x2='18'
                                y2='3'
                                stroke={edgeStyle(state).stroke}
                                strokeWidth='2'
                                strokeDasharray={edgeStyle(state).dash}
                            />
                        </svg>
                        {t.states[state]}
                    </span>
                ))}
            </div>
        </Panel>
    )
}

type Layer = 'canaries' | 'upstreams'

export function TopologyPage() {
    const topology = useSuspenseQuery(topologyQuery).data
    const fleet = useQuery(machinesQuery).data
    const machines: Machines = useMemo(() => new Map((fleet ?? []).map((m) => [m.name, m])), [fleet])
    const [group, setGroup] = useState('')
    const [layers, setLayers] = useState<Layer[]>([])
    const [q, setQ] = useState('')
    const [picked, setPicked] = useState<string | null>(null)

    const graph = useMemo(
        () =>
            buildGraph(topology, {
                group: group || undefined,
                canaries: layers.includes('canaries'),
                upstreams: layers.includes('upstreams'),
            }),
        [topology, group, layers],
    )
    const selected = picked && graph.nodes.some((n) => n.id === picked) ? picked : null
    const chain = useMemo(() => (selected ? chainOf(graph.edges, selected) : null), [graph, selected])
    const needle = q.trim().toLowerCase()
    const matches = useMemo(
        () => (needle ? graph.nodes.filter((n) => nameOf(n).toLowerCase().includes(needle)) : null),
        [graph, needle],
    )
    const lit = chain?.nodes ?? (matches ? new Set(matches.map((n) => n.id)) : null)

    const nodes = graph.nodes.map((n): TopologyNode => ({
        id: n.id,
        type: 'pill',
        position: {x: n.x, y: n.y},
        width: n.width,
        height: n.height,
        data: {
            ...n,
            tone: toneOf(n, machines, topology),
            dim: !!lit && !lit.has(n.id),
            selected: n.id === selected,
            onSelect: () => setPicked(n.id === selected ? null : n.id),
        },
        draggable: false,
        connectable: false,
    }))
    const edges = graph.edges.map((e): Edge => {
        const style = edgeStyle(e.state)
        const on = chain?.edges.has(e.id)
        return {
            id: e.id,
            source: e.source,
            target: e.target,
            label: e.label,
            animated: style.animated,
            style: {
                stroke: style.stroke,
                strokeWidth: on ? 3 : 2,
                strokeDasharray: style.dash,
                opacity: lit && !on ? 0.2 : 1,
            },
            labelStyle: {fill: 'var(--mz-text-dim)', fontSize: 11},
            labelBgStyle: {fill: 'var(--mz-surface)'},
            labelBgPadding: [6, 3],
            labelBgBorderRadius: 4,
        }
    })
    const node = graph.nodes.find((n) => n.id === selected)
    const empty = !topology.relays.length && !topology.servers.length && !topology.groups.length
    const select = (id: string) => setPicked(graph.nodes.some((n) => n.id === id) ? id : null)

    return (
        <div className='flex flex-col gap-4'>
            <PageHeader
                as='h1'
                title={
                    <span className='flex items-center gap-2'>
                        {t.title}
                        <InfoTip about={t.title}>{t.about}</InfoTip>
                    </span>
                }
                description={topology.draft ? `${t.description} ${t.draft}` : t.description}
            />
            {empty ? (
                <Card>
                    <Empty>
                        <EmptyMedia>
                            <Network />
                        </EmptyMedia>
                        <EmptyTitle>{t.empty}</EmptyTitle>
                        <EmptyDescription>{t.emptyDescription}</EmptyDescription>
                    </Empty>
                </Card>
            ) : (
                <>
                    <div
                        role='toolbar'
                        aria-label={t.toolbar}
                        className='flex flex-wrap items-center gap-3'
                    >
                        {topology.groups.length > 1 && (
                            <ToggleGroup
                                type='single'
                                appearance='segmented'
                                size='sm'
                                aria-label={t.groups}
                                value={group || 'all'}
                                onValueChange={(v) => v && setGroup(v === 'all' ? '' : v)}
                            >
                                <ToggleGroupItem value='all'>{t.allGroups}</ToggleGroupItem>
                                {topology.groups.map((g) => (
                                    <ToggleGroupItem
                                        key={g}
                                        value={g}
                                    >
                                        {g}
                                    </ToggleGroupItem>
                                ))}
                            </ToggleGroup>
                        )}
                        <span className='flex items-center gap-2'>
                            <span className='text-xs text-(--mz-text-dim)'>{t.layers}</span>
                            <ToggleGroup
                                type='multiple'
                                appearance='spaced'
                                size='sm'
                                aria-label={t.layers}
                                value={layers}
                                onValueChange={(v) => setLayers(v as Layer[])}
                            >
                                <ToggleGroupItem value='canaries'>
                                    <Eye />
                                    {t.canaries}
                                </ToggleGroupItem>
                                <ToggleGroupItem value='upstreams'>
                                    <Waypoints />
                                    {t.upstreamLines}
                                </ToggleGroupItem>
                            </ToggleGroup>
                        </span>
                        <Input
                            inputSize='sm'
                            type='search'
                            className='ml-auto w-48'
                            aria-label={t.search}
                            placeholder={t.search}
                            start={<Search />}
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && matches?.[0]) select(matches[0].id)
                            }}
                        />
                    </div>
                    <Card
                        className='flex h-[max(28rem,calc(100dvh-16rem))] flex-col overflow-hidden p-0 lg:flex-row'
                        onKeyDown={(e) => {
                            if (e.key === 'Escape') setPicked(null)
                        }}
                    >
                        <div className='relative min-h-72 min-w-0 flex-1'>
                            <ReactFlow
                                // A new layout fits the view again; a selection does not.
                                key={`${group}|${layers.join()}`}
                                nodes={nodes}
                                edges={edges}
                                nodeTypes={NODE_TYPES}
                                fitView
                                fitViewOptions={FIT}
                                minZoom={0.2}
                                nodesConnectable={false}
                                nodesFocusable={false}
                                elementsSelectable={false}
                                proOptions={{hideAttribution: true}}
                                onPaneClick={() => setPicked(null)}
                            >
                                <Background
                                    variant={BackgroundVariant.Dots}
                                    gap={20}
                                    size={1}
                                    color='var(--mz-border)'
                                />
                                <Controls
                                    position='bottom-right'
                                    orientation='horizontal'
                                    showInteractive={false}
                                />
                                <Legend />
                            </ReactFlow>
                        </div>
                        {node && (
                            <Inspector
                                node={node}
                                topology={topology}
                                machines={machines}
                                onSelect={select}
                                onClose={() => setPicked(null)}
                            />
                        )}
                    </Card>
                </>
            )}
            <Also topology={topology} />
        </div>
    )
}

type InspectorProps = {
    node: GraphNode
    topology: Topology
    machines: Machines
    onSelect: (id: string) => void
    onClose: () => void
}

/** The selected machine, group or line: a status line, four figures, then what it is linked to, one line a fact. */
function Inspector({node, topology, machines, onSelect, onClose}: InspectorProps) {
    const name = nameOf(node)
    const view = describe(node, topology, machines, onSelect)
    const machine = node.kind === 'relay' || node.kind === 'server' || node.kind === 'canary' ? name : null
    const opens = machine ?? (node.kind === 'upstream' ? node.server : null)
    return (
        <aside
            aria-label={name}
            className='flex max-h-[60%] w-full shrink-0 flex-col border-t border-(--mz-border) lg:max-h-none lg:w-90 lg:border-t-0 lg:border-l'
        >
            <header className='flex items-start gap-3 border-b border-(--mz-border) p-4'>
                <span className='flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--mz-well) text-(--mz-text-dim) [&>svg]:size-4'>
                    {ICON[node.kind]}
                </span>
                <span className='flex min-w-0 flex-1 flex-col gap-1'>
                    <span className='text-xs text-(--mz-text-dim)'>{t.kinds[node.kind]}</span>
                    <h2 className='truncate text-base leading-5 font-semibold'>{name}</h2>
                    <StatusText
                        tone={view.status.tone}
                        colored={view.status.tone !== 'ok'}
                        className='text-sm'
                    >
                        {view.status.text}
                    </StatusText>
                </span>
                <button
                    type='button'
                    onClick={onClose}
                    aria-label={t.close}
                    className='flex size-8 shrink-0 items-center justify-center rounded-md text-(--mz-text-dim) hover:bg-(--mz-well) hover:text-(--mz-text) focus-visible:ring-2 focus-visible:ring-(--mz-primary) focus-visible:outline-none'
                >
                    <X className='size-4' />
                </button>
            </header>
            <div className='flex flex-1 flex-col gap-5 overflow-y-auto p-4'>
                <dl className='grid grid-cols-2 gap-2'>
                    {view.facts.map((f) => (
                        <div
                            key={f.label}
                            className='flex min-w-0 flex-col gap-0.5 rounded-lg bg-(--mz-well) px-3 py-2'
                        >
                            <dt className='text-xs text-(--mz-text-dim)'>{f.label}</dt>
                            <dd
                                className={`truncate text-[15px] leading-6 font-semibold tabular-nums ${f.tone ? STATUS_TEXT[f.tone] : ''}`}
                            >
                                {f.value ?? en.common.none}
                            </dd>
                        </div>
                    ))}
                </dl>
                {view.sections.map((s) => (
                    <section
                        key={s.title}
                        className='flex flex-col gap-2'
                    >
                        <h3 className='text-xs font-medium tracking-wide text-(--mz-text-dim) uppercase'>{s.title}</h3>
                        {s.body}
                    </section>
                ))}
            </div>
            {opens && (
                <footer className='border-t border-(--mz-border) p-4'>
                    <Link
                        to='/machines/$name'
                        params={{name: opens}}
                        className='inline-flex w-full items-center justify-center gap-2 rounded-md bg-(--mz-well) px-3 py-2 text-sm font-medium hover:bg-(--mz-row-hover)'
                    >
                        {t.open}
                        <ArrowRight className='size-4' />
                    </Link>
                </footer>
            )}
        </aside>
    )
}

type Fact = {label: string; value: ReactNode; tone?: StatusTone}
type View = {status: {tone: StatusTone; text: string}; facts: Fact[]; sections: {title: string; body: ReactNode}[]}

/** A link to another node in the graph: selecting it moves the inspector there. */
function Jump({id, children, onSelect}: {id: string; children: ReactNode; onSelect: (id: string) => void}) {
    return (
        <button
            type='button'
            onClick={() => onSelect(id)}
            className='truncate text-left text-(--mz-primary-text) hover:underline focus-visible:underline focus-visible:outline-none'
        >
            {children}
        </button>
    )
}

/** Rows of one name and one state each: a group a relay carries, a server's line, a group's relays. */
function Rows({rows}: {rows: {key: string; name: ReactNode; state: ReactNode; extra?: ReactNode}[]}) {
    if (!rows.length) return <p className='text-sm text-(--mz-text-muted)'>{en.common.none}</p>
    return (
        <ul className='flex flex-col divide-y divide-(--mz-border) text-sm'>
            {rows.map((r) => (
                <li
                    key={r.key}
                    className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-1.5'
                >
                    <span className='min-w-0 truncate'>{r.name}</span>
                    <span className='flex items-center gap-2 text-(--mz-text-dim)'>
                        {r.state}
                        {r.extra && <span className='text-xs tabular-nums'>{r.extra}</span>}
                    </span>
                </li>
            ))}
        </ul>
    )
}

const certFact = (m?: Machine): Fact => {
    const days = m?.cert_days
    return {
        label: t.facts.certificate,
        value: days == null ? null : t.days(days),
        tone: days == null ? undefined : days < 7 ? 'bad' : days < CERT_WARN ? 'warn' : undefined,
    }
}

const machineLinks = (names: string[]) =>
    names.length ? (
        <span className='flex flex-wrap gap-x-2'>
            {names.map((n) => (
                <Link
                    key={n}
                    to='/machines/$name'
                    params={{name: n}}
                    className='text-(--mz-primary-text) hover:underline'
                >
                    {n}
                </Link>
            ))}
        </span>
    ) : null

/** What the inspector says of each kind of node. */
function describe(node: GraphNode, topology: Topology, machines: Machines, onSelect: (id: string) => void): View {
    if (node.kind === 'relay') {
        const r = node.relay
        const live = r.links.filter((l) => l.state === 'live').length
        const devices = r.links.reduce((sum, l) => sum + (l.devices ?? 0), 0)
        const role = [
            r.spare && t.role.spare,
            r.standby === true && t.role.standby,
            Array.isArray(r.standby) && r.standby.length > 0 && t.role.standbyIn(r.standby.join(', ')),
            r.standing_in_for && t.role.standsIn(r.standing_in_for),
            r.cdn_only && t.role.cdnOnly,
            !!r.off?.length && t.role.off(r.off.join(', ')),
        ].filter(Boolean)
        return {
            status: r.burnt
                ? {tone: 'bad', text: t.status.burnt}
                : r.burnt_for?.length
                  ? {tone: 'warn', text: t.status.burntFor(r.burnt_for.join(', '))}
                  : !r.facts
                    ? {tone: 'idle', text: t.status.waiting}
                    : r.links.length
                      ? {tone: ratioTone(live, r.links.length), text: t.status.relayLive(live, r.links.length)}
                      : {tone: 'idle', text: t.status.noGroups},
            facts: [
                {
                    label: t.facts.groupsLive,
                    value: r.links.length ? `${live}/${r.links.length}` : null,
                    tone: r.links.length ? ratioTone(live, r.links.length) : undefined,
                },
                {label: t.facts.devices, value: r.links.some((l) => l.devices != null) ? devices : null},
                {label: t.facts.entries, value: r.facts ? (r.entries?.length ?? 0) : null},
                certFact(machines.get(r.name)),
            ],
            sections: [
                {
                    title: t.sections.carries,
                    body: (
                        <Rows
                            rows={r.links.map((l) => {
                                const ms = fastest([l])
                                return {
                                    key: l.group,
                                    name: (
                                        <Jump
                                            id={`group:${l.group}`}
                                            onSelect={onSelect}
                                        >
                                            {l.group}
                                        </Jump>
                                    ),
                                    state: (
                                        <StatusText tone={linkTone(l.state)}>{t.states[l.state] ?? l.state}</StatusText>
                                    ),
                                    extra: ms != null ? t.ms(ms) : undefined,
                                }
                            })}
                        />
                    ),
                },
                {
                    title: t.sections.details,
                    body: (
                        <KeyValueList>
                            <KeyValue label={t.rows.entry}>
                                {r.entry_host && <span className='font-mono text-xs'>{r.entry_host}</span>}
                            </KeyValue>
                            <KeyValue label={t.rows.entries}>{r.entries?.join(' · ')}</KeyValue>
                            {role.length > 0 && <KeyValue label={t.rows.role}>{role.join(', ')}</KeyValue>}
                            {r.via.length > 0 && (
                                <KeyValue label={t.rows.through}>
                                    {r.via.join(', ')}
                                    {r.via_link && <span className='text-(--mz-text-dim)'> · {r.via_link}</span>}
                                </KeyValue>
                            )}
                            <KeyValue label={t.rows.watchedBy}>{machineLinks(node.watchedBy)}</KeyValue>
                        </KeyValueList>
                    ),
                },
            ],
        }
    }
    if (node.kind === 'server') {
        const s = node.server
        const ups = Object.entries(s.upstreams ?? {})
        const up = ups.filter(([, u]) => u.alive).length
        const relays = topology.relays.filter((r) => r.links.some((l) => l.group === s.group))
        const risk = s.exit_score?.risk
        return {
            status: s.burnt
                ? {tone: 'bad', text: t.status.burnt}
                : !s.facts
                  ? {tone: 'idle', text: t.status.waiting}
                  : ups.length
                    ? {tone: ratioTone(up, ups.length), text: t.status.linesUp(up, ups.length)}
                    : {tone: 'idle', text: t.status.noLines},
            facts: [
                {
                    label: t.facts.lines,
                    value: ups.length ? `${up}/${ups.length}` : null,
                    tone: ups.length ? ratioTone(up, ups.length) : undefined,
                },
                {
                    label: t.facts.exit,
                    value: s.exit ? (
                        <span className='flex items-center gap-1.5'>
                            <span className='truncate'>{s.exit}</span>
                            {risk != null && <span className='text-xs font-normal'>{t.score(risk)}</span>}
                            {s.exit_score && (
                                <InfoTip
                                    size='sm'
                                    about={t.facts.exit}
                                >
                                    <span className='whitespace-pre-line'>{scoreTitle(s.exit_score)}</span>
                                </InfoTip>
                            )}
                        </span>
                    ) : null,
                    tone: risk == null ? undefined : risk > 50 ? 'bad' : risk > 25 ? 'warn' : undefined,
                },
                {label: t.facts.relays, value: relays.length},
                certFact(machines.get(s.name)),
            ],
            sections: [
                {
                    title: t.sections.lines,
                    body: (
                        <Rows
                            rows={ups.map(([tag, u]) => ({
                                key: tag,
                                name: <span className='font-mono text-xs'>{tag}</span>,
                                state: (
                                    <StatusText tone={u.alive ? 'ok' : 'bad'}>
                                        {u.alive ? t.states.live : t.down}
                                    </StatusText>
                                ),
                                extra: u.alive && u.delay_ms != null ? t.ms(u.delay_ms) : undefined,
                            }))}
                        />
                    ),
                },
                {
                    title: t.sections.details,
                    body: (
                        <KeyValueList>
                            <KeyValue label={t.rows.domain}>
                                {s.domain && <span className='font-mono text-xs'>{t.port(s.domain, s.port)}</span>}
                            </KeyValue>
                            <KeyValue label={t.rows.transports}>{s.serves?.join(' · ')}</KeyValue>
                            <KeyValue label={t.rows.group}>
                                <Jump
                                    id={`group:${s.group}`}
                                    onSelect={onSelect}
                                >
                                    {s.group}
                                </Jump>
                            </KeyValue>
                            <KeyValue label={t.rows.watchedBy}>{machineLinks(node.watchedBy)}</KeyValue>
                        </KeyValueList>
                    ),
                },
            ],
        }
    }
    if (node.kind === 'group') {
        const carriers = topology.relays.flatMap((r) =>
            r.links.filter((l) => l.group === node.name).map((link) => ({relay: r, link})),
        )
        const live = carriers.filter((c) => c.link.state === 'live').length
        const servers = topology.servers.filter((s) => s.group === node.name)
        const devices = carriers.map((c) => c.link.devices).filter((d): d is number => d != null)
        return {
            status: carriers.length
                ? {tone: ratioTone(live, carriers.length), text: t.status.groupLive(live, carriers.length)}
                : {tone: 'idle', text: t.status.noRelays},
            facts: [
                {label: t.facts.servers, value: servers.length},
                {label: t.facts.relays, value: carriers.length},
                // Every relay lists the same devices for a group: the longest list is the group's.
                {label: t.facts.devices, value: devices.length ? Math.max(...devices) : null},
                {
                    label: t.facts.liveLinks,
                    value: carriers.length ? `${live}/${carriers.length}` : null,
                    tone: carriers.length ? ratioTone(live, carriers.length) : undefined,
                },
            ],
            sections: [
                {
                    title: t.sections.relays,
                    body: (
                        <Rows
                            rows={carriers.map(({relay, link}) => {
                                const ms = fastest([link])
                                return {
                                    key: relay.name,
                                    name: (
                                        <Jump
                                            id={`relay:${relay.name}`}
                                            onSelect={onSelect}
                                        >
                                            {relay.name}
                                        </Jump>
                                    ),
                                    state: (
                                        <StatusText tone={linkTone(link.state)}>
                                            {t.states[link.state] ?? link.state}
                                        </StatusText>
                                    ),
                                    extra: ms != null ? t.ms(ms) : undefined,
                                }
                            })}
                        />
                    ),
                },
                {
                    title: t.sections.servers,
                    body: (
                        <Rows
                            rows={servers.map((s) => {
                                const tone = toneOf(
                                    {id: `server:${s.name}`, kind: 'server', server: s, watchedBy: []},
                                    machines,
                                    topology,
                                )
                                return {
                                    key: s.name,
                                    name: (
                                        <Jump
                                            id={`server:${s.name}`}
                                            onSelect={onSelect}
                                        >
                                            {s.name}
                                        </Jump>
                                    ),
                                    state: <Dot tone={tone} />,
                                    extra: metricOf({
                                        id: `server:${s.name}`,
                                        kind: 'server',
                                        server: s,
                                        watchedBy: [],
                                    })?.text,
                                }
                            })}
                        />
                    ),
                },
            ],
        }
    }
    if (node.kind === 'canary') {
        const m = machines.get(node.name)
        return {
            status: {tone: m ? verdict(m) : 'idle', text: t.status.watching(node.watches.length)},
            facts: [
                {label: t.facts.watches, value: node.watches.length},
                {label: t.facts.reading, value: m?.reading_at ? ago(m.reading_at) : null},
            ],
            sections: [
                {
                    title: t.sections.watches,
                    body: (
                        <Rows
                            rows={node.watches.map((w) => {
                                const relay = topology.relays.find((r) => r.name === w)
                                const id = relay ? `relay:${w}` : `server:${w}`
                                const watched = machines.get(w)
                                return {
                                    key: w,
                                    name: (
                                        <Jump
                                            id={id}
                                            onSelect={onSelect}
                                        >
                                            {w}
                                        </Jump>
                                    ),
                                    state: <Dot tone={watched ? verdict(watched) : 'idle'} />,
                                }
                            })}
                        />
                    ),
                },
            ],
        }
    }
    const u = node.upstream
    return {
        status: u.alive ? {tone: 'ok', text: t.status.lineUp(u.delay_ms)} : {tone: 'bad', text: t.status.lineDown},
        facts: [
            {label: t.facts.delay, value: u.alive && u.delay_ms != null ? t.ms(u.delay_ms) : null},
            {
                label: t.facts.state,
                value: u.alive ? t.states.live : t.down,
                tone: u.alive ? 'ok' : 'bad',
            },
        ],
        sections: [
            {
                title: t.sections.details,
                body: (
                    <KeyValueList>
                        <KeyValue label={t.rows.server}>
                            <Jump
                                id={`server:${node.server}`}
                                onSelect={onSelect}
                            >
                                {node.server}
                            </Jump>
                        </KeyValue>
                    </KeyValueList>
                ),
            },
        ],
    }
}

type ExitScore = Schemas['ExitScore']

/** The score's tooltip: where it comes from, its risk, the network's type, and what the exit is listed as. */
export function scoreTitle(score: ExitScore): string {
    const known = (['proxy', 'vpn', 'hosting'] as const).filter((k) => typeof score[k] === 'boolean')
    const listed = known.filter((k) => score[k]).map((k) => t.flags[k])
    return [
        t.scoreHint,
        score.risk != null && t.risk(score.risk),
        score.type && t.network(score.type),
        known.length > 0 && (listed.length ? t.listed(listed.join(', ')) : t.unlisted),
    ]
        .filter(Boolean)
        .join('\n')
}

/** Client machines and pools: neither is a node, so one quiet card below the graph. */
function Also({topology}: {topology: Topology}) {
    const clients = Object.entries(topology.clients)
    const pools = Object.entries(topology.pools)
    if (!clients.length && !pools.length) return null
    return (
        <Card aria-label={t.also}>
            <div className='grid gap-6 md:grid-cols-2'>
                <Listing
                    title={t.clients}
                    rows={clients}
                />
                <Listing
                    title={t.pools}
                    rows={pools.map(([name, members]) => [name, members.join(', ')])}
                />
            </div>
        </Card>
    )
}

function Listing({title, rows}: {title: string; rows: [string, string][]}) {
    if (!rows.length) return null
    return (
        <section className='flex flex-col gap-2'>
            <h2 className='text-xs font-medium tracking-wide text-(--mz-text-dim) uppercase'>{title}</h2>
            <KeyValueList>
                {rows.map(([name, value]) => (
                    <KeyValue
                        key={name}
                        label={name}
                    >
                        {value}
                    </KeyValue>
                ))}
            </KeyValueList>
        </section>
    )
}
