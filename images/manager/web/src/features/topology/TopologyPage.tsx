import {Badge, Card, Empty, EmptyDescription, EmptyMedia, EmptyTitle, PageHeader} from '@morze/ui'
import {useSuspenseQuery} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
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
import {Boxes, Eye, Network, RadioTower, Server} from 'lucide-react'
import {useMemo, type ReactNode} from 'react'

import type {Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

import {topologyQuery} from './api'
import {buildGraph, type EdgeState, type Positioned} from './graph'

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
}
const edgeStyle = (state: EdgeState) => EDGE[state] ?? ABSENT

type Data = Positioned & Record<string, unknown>
type TopologyNode = Node<Data, 'topology'>

/** About what one row of chips holds in a node: the rest is a count, and the whole list the row's tooltip. */
const CHIP_CHARS = 30

/** How many of items fit one row: the first always does. */
function fit(items: string[]): number {
    let chars = 0
    const over = items.findIndex((item) => (chars += item.length + 2) > CHIP_CHARS)
    return over === -1 ? items.length : Math.max(over, 1)
}

function Chips({items}: {items: string[]}) {
    if (!items.length) return null
    const shown = items.slice(0, fit(items))
    const more = items.length - shown.length
    return (
        <span
            className='flex flex-nowrap gap-1 overflow-hidden'
            title={items.join(', ')}
        >
            {[...shown, ...(more ? [`+${more}`] : [])].map((item) => (
                <span
                    key={item}
                    className='shrink-0 rounded bg-(--mz-well) px-1.5 py-px font-mono text-[10px] leading-4 text-(--mz-text-dim)'
                >
                    {item}
                </span>
            ))}
        </span>
    )
}

function Watched({by}: {by: string[]}) {
    if (!by.length) return null
    return (
        <span className='flex items-center gap-1 text-[11px] leading-4 text-(--mz-text-dim)'>
            <Eye className='size-3' />
            {t.watchedBy(by.join(', '))}
        </span>
    )
}

function Frame({accent, burnt, children}: {accent: string; burnt?: boolean; children: ReactNode}) {
    return (
        <div
            className={`flex h-full w-full flex-col justify-center gap-1.5 overflow-hidden rounded-xl border border-l-4 bg-(--mz-elevated) px-3 py-2 text-left shadow-md transition-shadow hover:shadow-lg ${
                burnt ? 'border-(--mz-danger) ring-2 ring-(--mz-danger)/30' : `border-(--mz-border-strong) ${accent}`
            }`}
        >
            <Handle
                type='target'
                position={Position.Left}
                className='border-0! bg-transparent!'
            />
            {children}
            <Handle
                type='source'
                position={Position.Right}
                className='border-0! bg-transparent!'
            />
        </div>
    )
}

function Title({icon, name, children}: {icon: ReactNode; name: string; children?: ReactNode}) {
    return (
        <span className='flex h-6 min-w-0 items-center gap-2'>
            <span className='text-(--mz-text-dim) [&>svg]:size-4'>{icon}</span>
            <span className='truncate text-sm leading-5 font-semibold'>{name}</span>
            {children}
        </span>
    )
}

function BurntBadge() {
    return (
        <Badge
            variant='solid'
            tone='danger'
        >
            {t.burnt}
        </Badge>
    )
}

type ExitScore = Schemas['ExitScore']

/** The score's colour by proxycheck.io's own risk bands: to 25 low, to 50 middling, above it high. */
const riskTone = (risk?: number | null) =>
    risk == null
        ? 'bg-(--mz-well) text-(--mz-text-dim)'
        : risk <= 25
          ? 'bg-(--mz-success)/15 text-(--mz-success-text)'
          : risk <= 50
            ? 'bg-(--mz-warning)/15 text-(--mz-warning-text)'
            : 'bg-(--mz-danger)/15 text-(--mz-danger-text)'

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

function ScoreBadge({score}: {score: ExitScore}) {
    return (
        <span
            className={`shrink-0 rounded px-1.5 py-px font-mono text-[10px] leading-4 ${riskTone(score.risk)}`}
            title={scoreTitle(score)}
        >
            {t.score(score.risk)}
        </span>
    )
}

function TopologyNodeView({data}: NodeProps<TopologyNode>) {
    if (data.kind === 'group')
        return (
            <Frame accent='border-l-(--mz-primary)'>
                <span className='text-[11px] leading-4 tracking-wide text-(--mz-text-dim) uppercase'>{t.group}</span>
                <Title
                    icon={<Boxes />}
                    name={data.name}
                />
            </Frame>
        )
    if (data.kind === 'server') {
        const s = data.server
        const ups = Object.values(s.upstreams ?? {})
        const up = ups.filter((u) => u.alive).length
        return (
            <Frame
                accent='border-l-(--mz-info)'
                burnt={s.burnt}
            >
                <Title
                    icon={<Server />}
                    name={s.name}
                >
                    {s.burnt && <BurntBadge />}
                </Title>
                <span
                    className='truncate font-mono text-[11px] leading-4 text-(--mz-text-dim)'
                    title={s.facts && s.domain ? t.port(s.domain, s.port) : undefined}
                >
                    {s.facts ? s.domain : t.waiting}
                </span>
                {s.exit && (
                    <span className='flex min-w-0 items-center gap-1.5'>
                        <span
                            className='truncate text-[11px] leading-4 text-(--mz-text-dim)'
                            title={t.exitHint}
                        >
                            {t.exit(s.exit)}
                        </span>
                        {s.exit_score && <ScoreBadge score={s.exit_score} />}
                    </span>
                )}
                {ups.length > 0 && (
                    <span
                        className={`text-[11px] leading-4 ${up < ups.length ? 'text-(--mz-danger-text)' : 'text-(--mz-text-dim)'}`}
                    >
                        {t.upstreams(up, ups.length)}
                    </span>
                )}
                <Chips items={s.serves ?? []} />
                <Watched by={data.watchedBy} />
            </Frame>
        )
    }
    const r = data.relay
    return (
        <Frame
            accent='border-l-(--mz-accent)'
            burnt={r.burnt}
        >
            <Title
                icon={<RadioTower />}
                name={r.name}
            >
                {r.burnt && <BurntBadge />}
                {r.spare && <Badge variant='outline'>{t.spare}</Badge>}
                {r.standby && <Badge variant='outline'>{t.standby}</Badge>}
            </Title>
            <span className='truncate font-mono text-[11px] leading-4 text-(--mz-text-dim)'>
                {r.facts ? r.entry_host : t.waiting}
            </span>
            <Chips items={r.entries ?? []} />
            {!!r.off?.length && (
                <span className='text-[11px] leading-4 text-(--mz-danger-text)'>{t.off(r.off.join(', '))}</span>
            )}
            {r.standing_in_for && (
                <span className='text-[11px] leading-4 text-(--mz-info-text)'>{t.standsIn(r.standing_in_for)}</span>
            )}
            <Watched by={data.watchedBy} />
        </Frame>
    )
}

const NODE_TYPES = {topology: TopologyNodeView}

/**
 * Room around the graph, in pixels (xyflow reads a bare number as pixels, so 0.15 was none): below, the height of
 * the legend's and the controls' row, so neither covers a node; and no closer than life size, so a network of three
 * nodes doesn't fill the pane edge to edge.
 */
const FIT = {padding: {top: 40, right: 48, bottom: 64, left: 48}, maxZoom: 1}

function Legend() {
    return (
        <Panel position='bottom-left'>
            <div className='mz-panel flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg px-3 py-1.5 text-xs'>
                <span className='font-medium'>{t.legend}</span>
                {['live', 'down', 'refused', 'starting', 'absent', 'via'].map((state) => (
                    <span
                        key={state}
                        className='flex items-center gap-2 text-(--mz-text-dim)'
                    >
                        <svg
                            width='28'
                            height='6'
                            aria-hidden
                        >
                            <line
                                x1='0'
                                y1='3'
                                x2='28'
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

export function TopologyPage() {
    const topology = useSuspenseQuery(topologyQuery).data
    const navigate = useNavigate()
    const {nodes, edges} = useMemo(() => {
        const graph = buildGraph(topology)
        return {
            nodes: graph.nodes.map((n): TopologyNode => ({
                id: n.id,
                type: 'topology',
                position: {x: n.x, y: n.y},
                width: n.width,
                height: n.height,
                data: n as Data,
                draggable: false,
                connectable: false,
            })),
            edges: graph.edges.map((e): Edge => {
                const style = edgeStyle(e.state)
                return {
                    id: e.id,
                    source: e.source,
                    target: e.target,
                    label: e.label,
                    animated: style.animated,
                    style: {stroke: style.stroke, strokeWidth: 2, strokeDasharray: style.dash},
                    labelStyle: {fill: 'var(--mz-text-dim)', fontSize: 11},
                    labelBgStyle: {fill: 'var(--mz-surface)'},
                    labelBgPadding: [6, 3],
                    labelBgBorderRadius: 4,
                }
            }),
        }
    }, [topology])
    const empty = !topology.relays.length && !topology.servers.length && !topology.groups.length
    const clients = Object.entries(topology.clients)
    const pools = Object.entries(topology.pools)

    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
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
                <Card className='h-[max(28rem,calc(100dvh-14rem))] overflow-hidden p-0'>
                    <ReactFlow
                        nodes={nodes}
                        edges={edges}
                        nodeTypes={NODE_TYPES}
                        fitView
                        fitViewOptions={FIT}
                        minZoom={0.2}
                        nodesConnectable={false}
                        elementsSelectable={false}
                        proOptions={{hideAttribution: true}}
                        onNodeClick={(_, node) => {
                            const d = node.data
                            if (d.kind === 'relay') void navigate({to: '/machines/$name', params: {name: d.relay.name}})
                            if (d.kind === 'server')
                                void navigate({to: '/machines/$name', params: {name: d.server.name}})
                        }}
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
                </Card>
            )}
            {(clients.length > 0 || pools.length > 0) && (
                <div className='grid gap-4 md:grid-cols-2'>
                    {clients.length > 0 && (
                        <Listing
                            title={t.clients}
                            rows={clients.map(([name, device]) => [name, device])}
                        />
                    )}
                    {pools.length > 0 && (
                        <Listing
                            title={t.pools}
                            rows={pools.map(([name, members]) => [name, members.join(', ')])}
                        />
                    )}
                </div>
            )}
        </div>
    )
}

function Listing({title, rows}: {title: string; rows: [string, string][]}) {
    return (
        <Card>
            <div className='flex flex-col gap-2 text-sm'>
                <span className='font-semibold'>{title}</span>
                {rows.map(([name, value]) => (
                    <span
                        key={name}
                        className='flex justify-between gap-4'
                    >
                        <span>{name}</span>
                        <span className='truncate text-(--mz-text-dim)'>{value}</span>
                    </span>
                ))}
            </div>
        </Card>
    )
}
