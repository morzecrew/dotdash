import {cn, DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    Background,
    BackgroundVariant,
    EdgeLabelRenderer,
    getBezierPath,
    Handle,
    MiniMap,
    Position,
    ReactFlow,
    useReactFlow,
    useViewport,
    type Edge,
    type EdgeProps,
    type Node,
    type NodeProps,
} from '@xyflow/react'
import {
    CircleHelp,
    CircleX,
    Cloud,
    Eye,
    Maximize,
    Minus,
    Monitor,
    Network,
    Plus,
    Search,
    SlidersHorizontal,
    Smartphone,
    TriangleAlert,
    Waypoints,
    type LucideIcon,
} from 'lucide-react'
import {useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties} from 'react'

import {cdnsQuery} from '@/features/cdns/api'
import {machinesQuery} from '@/features/machines/api'
import {en} from '@/shared/i18n/en'
import {LINK_TONE} from '@/shared/states'
import {Button, buttonClass} from '@/shared/ui/Button'
import {Card, Row, RowList, SectionHeader} from '@/shared/ui/Card'
import {EmptyState} from '@/shared/ui/EmptyState'
import {Legend, type LegendItem} from '@/shared/ui/Legend'
import {PageHeader} from '@/shared/ui/PageHeader'
import {MenuContent} from '@/shared/ui/Menu'
import {CheckItem, MultiPicker} from '@/shared/ui/Picker'
import {Tag} from '@/shared/ui/StatusText'
import {Hint} from '@/shared/ui/Tip'

import {topologyQuery, type Topology} from './api'
import {
    buildGraph,
    chainOf,
    figureOf,
    findsBy,
    nameOf,
    RANKSEP,
    ranksOf,
    type Figure,
    type GraphEdge,
    type GraphNode,
    type Machines,
    type Positioned,
} from './graph'
import {ICON, Inspector} from './Inspector'

const t = en.topology

/** Room around the graph at life size: 56 above and below clears the legend and the controls, 40 at the sides. */
const PAD = {x: 40, y: 56}
const FIT = {padding: {top: PAD.y, bottom: PAD.y, left: PAD.x, right: PAD.x}, maxZoom: 1}
const MAX_RANKSEP = 240

/**
 * Each pill's width from its text (14/500 name, 12/400 figure), so dagre lays out real sizes; 120 at least. A CDN's
 * smaller pill: a 13/500 name, 88 at least.
 */
function measurer() {
    const ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
    const width = (text: string, font: string) => {
        if (!ctx) return text.length * 7.5
        ctx.font = `${font} "Golos Text", sans-serif`
        return ctx.measureText(text).width
    }
    return (n: GraphNode, fig: Figure | null) => {
        const cdn = n.kind === 'cdn'
        const icons = fig?.tone === 'bad' || fig?.tone === 'warn' ? 18 : 0
        return Math.max(
            cdn ? 88 : 120,
            Math.ceil(
                (cdn ? 54 : 64) +
                    width(nameOf(n), cdn ? '500 13px' : '500 14px') +
                    (fig ? 14 + width(fig.text, '400 12px') + icons : 0),
            ),
        )
    }
}

type PillData = Positioned & {
    fig: Figure | null
    dim: boolean
    match: boolean
    selected: boolean
    onSelect: () => void
}
type PillNode = Node<PillData & Record<string, unknown>, 'pill'>

const HIDDEN: CSSProperties = {opacity: 0, pointerEvents: 'none'}

function Pill({data}: NodeProps<PillNode>) {
    const {fig} = data
    const Icon = ICON[data.kind]
    const FigIcon = fig?.tone === 'bad' ? CircleX : fig?.tone === 'warn' ? TriangleAlert : null
    return (
        <>
            <Handle
                type='target'
                position={Position.Left}
                isConnectable={false}
                style={HIDDEN}
            />
            <button
                type='button'
                onClick={data.onSelect}
                aria-pressed={data.selected}
                aria-label={`${t.kinds[data.kind]} ${nameOf(data)}${fig ? `, ${fig.text}` : ''}`}
                className={cn(
                    'tp-node',
                    data.kind === 'group' && 'tp-node--group',
                    data.kind === 'cdn' && 'tp-node--cdn',
                    data.kind === 'cdn' && data.paused && 'is-muted',
                    data.kind === 'upstream' && data.aside && 'tp-node--aside',
                    fig?.tone && `tp-node--${fig.tone}`,
                    data.selected && 'is-selected',
                    data.match && 'is-match',
                    data.dim && 'is-dim',
                )}
            >
                <span className='tp-node__icon'>
                    <Icon className='k-icon' />
                </span>
                <span className='tp-node__name'>{nameOf(data)}</span>
                {fig && (
                    <span className='tp-node__fig'>
                        {FigIcon && <FigIcon className='k-icon' />}
                        {fig.ms != null ? (
                            <>
                                {fig.ms}
                                <span className='k-unit'>{t.units.ms}</span>
                            </>
                        ) : (
                            fig.text
                        )}
                    </span>
                )}
            </button>
            <Handle
                type='source'
                position={Position.Right}
                isConnectable={false}
                style={HIDDEN}
            />
        </>
    )
}

type LineData = {
    state: string
    label?: string
    tone?: 'via' | 'bad' | 'warn'
    /** What its style means, on hover: a CDN's line, in place of a legend. */
    tip?: string
    muted?: boolean
    chain: boolean
    dim: boolean
}
type LineEdge = Edge<LineData & Record<string, unknown>, 'line'>

/**
 * A left-to-right bezier, no arrowheads; grey when fine, coloured only when not, its label at the midpoint. One with a
 * tip has a wider unseen stroke over it to hover.
 */
function Line({sourceX, sourceY, targetX, targetY, data}: EdgeProps<LineEdge>) {
    const [d, x, y] = getBezierPath({
        sourceX,
        sourceY,
        sourcePosition: Position.Right,
        targetX,
        targetY,
        targetPosition: Position.Left,
    })
    if (!data) return null
    return (
        <>
            <path
                d={d}
                className={cn(
                    'tp-edge',
                    data.state !== 'live' && data.state !== 'serves' && `tp-edge--${data.state}`,
                    data.chain && 'is-chain',
                    data.muted && 'is-muted',
                    data.dim && 'is-dim',
                )}
            />
            {data.tip && (
                <Hint content={data.tip}>
                    <path
                        d={d}
                        className='tp-edge-hit'
                    />
                </Hint>
            )}
            {data.label && (
                <EdgeLabelRenderer>
                    <span
                        className={cn('tp-label', data.tone && `tp-label--${data.tone}`, data.dim && 'is-dim')}
                        style={{left: x, top: y}}
                    >
                        {data.label}
                    </span>
                </EdgeLabelRenderer>
            )}
        </>
    )
}

const NODE_TYPES = {pill: Pill}
const EDGE_TYPES = {line: Line}

/** Every state the graph draws, by its legend word; a state not here draws as absent. */
const WORD: Record<string, string> = {
    live: 'live',
    serves: 'live',
    watch: 'watch',
    via: 'via',
    down: 'down',
    refused: 'refused',
    starting: 'starting',
    waits: 'waits',
    absent: 'absent',
    blocked: 'blocked',
    up: 'up',
    aside: 'up',
    gone: 'gone',
}
/** A legend word's tone: its state's (LINK_TONE), a waiting leg's muted. */
const tones: Record<string, LegendItem['tone']> = {...LINK_TONE, waits: undefined} as Record<string, LegendItem['tone']>
/** Problems first, then the neutral words. */
const ORDER = ['down', 'refused', 'blocked', 'gone', 'starting', 'waits', 'absent', 'live', 'watch', 'up', 'via']
const MARK: Record<string, string> = {
    down: 'tp-key',
    refused: 'tp-key tp-key--dash',
    blocked: 'tp-key tp-key--dots',
    gone: 'tp-key tp-key--dash',
    starting: 'tp-key tp-key--dash',
    waits: 'tp-key tp-key--sparse',
    absent: 'tp-key tp-key--sparse',
    live: 'tp-key tp-key--live',
    watch: 'tp-key tp-key--dots tp-key--live',
    up: 'tp-key tp-key--live tp-key--thin',
    via: 'tp-key tp-key--dash',
}

const word = (state: string) => WORD[state] ?? 'absent'

/** A CDN's line to its machine, by its kind: its tooltip says what it means, never the legend. */
const FRONT = new Set(['site', 'door'])

/**
 * The legend from the edges drawn, CDNs' lines aside: with no problem and nothing waiting, one calm line ("All 4 links
 * live") and the keys of the neutral layers beside it; else every drawn word with its count, problems first.
 */
export function legendOf(edges: GraphEdge[]): LegendItem[] {
    const counts = new Map<string, number>()
    for (const e of edges) if (!FRONT.has(e.state)) counts.set(word(e.state), (counts.get(word(e.state)) ?? 0) + 1)
    const item = (w: string): LegendItem => ({
        key: w,
        mark: <span className={MARK[w]} />,
        label: t.states[w],
        count: w === 'via' ? undefined : counts.get(w),
        tone: w === 'via' ? 'primary' : (tones[w] ?? undefined),
        tip: t.stateTips[w],
    })
    const drawn = ORDER.filter((w) => counts.has(w))
    if (drawn.some((w) => LINK_TONE[w] || w === 'absent') || !counts.has('live')) return drawn.map(item)
    const links = edges.filter((e) => e.id.startsWith('link:')).length || (counts.get('live') ?? 0)
    return [
        {
            key: 'calm',
            mark: <span className='k-dot k-dot--ok' />,
            label: t.allLive(links),
            tip: t.stateTips.calm,
        },
        ...drawn.filter((w) => w !== 'live').map(item),
    ]
}

function GraphControls() {
    const {zoomIn, zoomOut, fitView} = useReactFlow()
    const {zoom} = useViewport()
    return (
        <div
            className='tp-over tp-over--controls'
            role='group'
            aria-label={t.zoom}
        >
            <button
                type='button'
                className='tp-ctl'
                aria-label={t.zoomOut}
                onClick={() => void zoomOut()}
            >
                <Minus className='k-icon k-icon--sm' />
            </button>
            <span className='tp-zoom'>{Math.round(zoom * 100)} %</span>
            <button
                type='button'
                className='tp-ctl'
                aria-label={t.zoomIn}
                onClick={() => void zoomIn()}
            >
                <Plus className='k-icon k-icon--sm' />
            </button>
            <span
                className='tp-ctl-rule'
                aria-hidden
            />
            <button
                type='button'
                className='tp-ctl'
                aria-label={t.fit}
                onClick={() => void fitView(FIT)}
            >
                <Maximize className='k-icon k-icon--sm' />
            </button>
        </div>
    )
}

/** Fits the view again when the layout or the pane changes: a new width, the inspector opening or closing. */
function Refit({on}: {on: string}) {
    const {fitView} = useReactFlow()
    useEffect(() => {
        const frame = requestAnimationFrame(() => void fitView(FIT))
        return () => cancelAnimationFrame(frame)
    }, [on, fitView])
    return null
}

type Layer = 'canaries' | 'upstreams' | 'cdns'
/** What Show adds beside the machines, each a toggle in its menu. */
const LAYERS: {layer: Layer; icon: LucideIcon; label: string}[] = [
    {layer: 'canaries', icon: Eye, label: en.topology.canaries},
    {layer: 'upstreams', icon: Waypoints, label: en.topology.upstreamLines},
    {layer: 'cdns', icon: Cloud, label: en.topology.cdns},
]
/** The layers Show had on, kept in this browser for the next visit. */
const SHOWN = 'dotdash-topology-layers'
const storedLayers = (): Layer[] => {
    try {
        const v: unknown = JSON.parse(localStorage.getItem(SHOWN) ?? '[]')
        return Array.isArray(v) ? LAYERS.map((l) => l.layer).filter((l) => v.includes(l)) : []
    } catch {
        return []
    }
}

export function TopologyPage() {
    const topology = useSuspenseQuery(topologyQuery).data
    const fleet = useQuery(machinesQuery).data
    const machines: Machines = useMemo(() => new Map((fleet ?? []).map((m) => [m.name, m])), [fleet])
    const empty = !topology.relays.length && !topology.servers.length && !topology.groups.length
    return (
        <div className='tp-page'>
            <PageHeader
                title={
                    <>
                        {t.title}
                        {topology.draft ? (
                            <Tag tone='draft'>{t.draftTag}</Tag>
                        ) : (
                            <Hint content={t.about}>
                                <button
                                    type='button'
                                    className='k-info'
                                    aria-label={t.aboutLabel}
                                >
                                    <CircleHelp className='k-icon' />
                                </button>
                            </Hint>
                        )}
                    </>
                }
                status={topology.draft ? t.draft : t.description}
            />
            {empty ? (
                <Card>
                    <EmptyState
                        icon={Network}
                        title={t.empty}
                        actions={
                            <Link
                                to='/machines'
                                className={buttonClass({variant: 'secondary'})}
                            >
                                {t.openMachines}
                            </Link>
                        }
                    >
                        {t.emptyDescription}
                    </EmptyState>
                </Card>
            ) : (
                <Graph
                    topology={topology}
                    machines={machines}
                />
            )}
            <Also topology={topology} />
        </div>
    )
}

type GraphProps = {topology: Topology; machines: Machines}

/**
 * The toolbar, then the graph in its card: full width, down to the window's foot whatever the graph's size (360 px at
 * least, 600 while the inspector is open), ranks stretched to fill the pane, fitted and centred again whenever the pane
 * or the layout changes.
 */
function Graph({topology, machines}: GraphProps) {
    // The groups shown, or null for every group.
    const [shown, setShown] = useState<string[] | null>(null)
    const [layers, setLayers] = useState<Layer[]>(storedLayers)
    const cdns = useQuery({...cdnsQuery, enabled: layers.includes('cdns')}).data
    const [q, setQ] = useState('')
    const [picked, setPicked] = useState<string | null>(null)
    const pane = useRef<HTMLDivElement>(null)
    const card = useRef<HTMLElement>(null)
    const [size, setSize] = useState({w: 0, h: 0})
    const [fonts, setFonts] = useState(0)
    // Where the card starts on the page: the header and the toolbar above it, as the window's width wraps them.
    const [top, setTop] = useState(240)
    useLayoutEffect(() => {
        const el = pane.current
        if (!el) return
        const seen = new ResizeObserver(([e]) => e && setSize({w: e.contentRect.width, h: e.contentRect.height}))
        seen.observe(el)
        return () => seen.disconnect()
    }, [])
    // The names are measured in the kit's font: once it has loaded, again.
    useEffect(() => {
        void document.fonts?.ready.then(() => setFonts(1))
    }, [])
    useLayoutEffect(() => {
        const place = () =>
            card.current && setTop(Math.round(card.current.getBoundingClientRect().top + window.scrollY))
        place()
        window.addEventListener('resize', place)
        return () => window.removeEventListener('resize', place)
    }, [fonts])

    const graph = useMemo(() => {
        void fonts
        const measure = measurer()
        const opts = {
            groups: shown ?? undefined,
            canaries: layers.includes('canaries'),
            upstreams: layers.includes('upstreams'),
            cdns: layers.includes('cdns'),
        }
        const width = (n: GraphNode) => measure(n, figureOf(n, topology, machines))
        const first = buildGraph(topology, opts, {machines, width, cdns})
        const ranks = ranksOf(first.nodes)
        if (ranks < 2 || !size.w) return first
        const spare = size.w - 2 * PAD.x - first.width
        const ranksep = Math.min(MAX_RANKSEP, Math.max(RANKSEP, RANKSEP + spare / (ranks - 1)))
        return ranksep === RANKSEP ? first : buildGraph(topology, opts, {machines, width, ranksep, cdns})
    }, [topology, machines, shown, layers, size.w, fonts, cdns])

    const selected = picked && graph.nodes.some((n) => n.id === picked) ? picked : null
    const chain = useMemo(() => (selected ? chainOf(graph.edges, selected) : null), [graph, selected])
    const needle = q.trim().toLowerCase()
    const matches = useMemo(
        () => (needle ? graph.nodes.filter((n) => findsBy(n).some((s) => s.toLowerCase().includes(needle))) : null),
        [graph, needle],
    )
    const matched = new Set(matches?.map((n) => n.id))
    const lit = chain?.nodes ?? (matches ? matched : null)
    const drawn = useMemo(() => new Set(graph.nodes.map((n) => n.id)), [graph])
    const select = (id: string) => setPicked(drawn.has(id) ? id : null)
    const toggle = (layer: Layer) => {
        const next = layers.includes(layer) ? layers.filter((l) => l !== layer) : [...layers, layer]
        setLayers(next)
        try {
            localStorage.setItem(SHOWN, JSON.stringify(next))
        } catch {
            // Site data blocked: it holds for this visit.
        }
    }

    const nodes = graph.nodes.map((n): PillNode => ({
        id: n.id,
        type: 'pill',
        position: {x: n.x, y: n.y},
        width: n.width,
        height: n.height,
        // Its size and where the lines meet it, given: a node made anew each render keeps nothing xyflow measured,
        // and the lines and the fit wait on both.
        measured: {width: n.width, height: n.height},
        handles: [
            {type: 'target', position: Position.Left, x: 0, y: n.height / 2 - 0.5},
            {type: 'source', position: Position.Right, x: n.width - 1, y: n.height / 2 - 0.5},
        ],
        data: {
            ...n,
            fig: figureOf(n, topology, machines),
            dim: !!lit && !lit.has(n.id),
            match: !chain && matched.has(n.id),
            selected: n.id === selected,
            onSelect: () => setPicked(n.id === selected ? null : n.id),
        },
        draggable: false,
        connectable: false,
    }))
    // A canary's line draws where it finds a path blocked, or for the canary or a machine it watches once selected:
    // every watch drawn at once crosses the whole graph.
    const edges = graph.edges.flatMap((e): LineEdge[] =>
        e.state !== 'watch' || chain?.edges.has(e.id) ? [line(e)] : [],
    )
    function line(e: (typeof graph.edges)[number]): LineEdge {
        const on = !!chain?.edges.has(e.id)
        const dim = !!lit && !on && !(matches && !chain && matched.has(e.source) && matched.has(e.target))
        return {
            id: e.id,
            type: 'line',
            source: e.source,
            target: e.target,
            data: {
                state: e.state,
                chain: on,
                dim,
                ...(e.state === 'site' || e.state === 'door'
                    ? {tip: frontTip(graph.nodes, e), muted: e.muted}
                    : e.state === 'via'
                      ? {label: t.via(e.label ?? ''), tone: 'via'}
                      : e.state === 'blocked'
                        ? {label: t.blockedLabel(e.cause), tone: 'bad'}
                        : e.state === 'refused'
                          ? {label: t.states.refused, tone: 'bad'}
                          : e.label
                            ? {label: e.label}
                            : {}),
            },
        }
    }
    const node = graph.nodes.find((n) => n.id === selected)
    const find = layers.includes('cdns') ? t.searchCdns : t.search
    const height = `calc(100dvh - ${top + 32}px)`
    // The minimap only when the graph is larger than the pane at life size.
    const overflows = size.w > 0 && (graph.width + 2 * PAD.x > size.w + 1 || graph.height + 2 * PAD.y > size.h + 1)

    return (
        <>
            <div
                className='tp-toolbar'
                role='toolbar'
                aria-label={t.toolbar}
            >
                {topology.groups.length > 1 && (
                    <MultiPicker
                        aria-label={t.groups}
                        all={t.allGroups}
                        value={shown ?? topology.groups}
                        onChange={(v) => setShown(v.length === topology.groups.length ? null : v)}
                        options={topology.groups.map((g) => ({value: g}))}
                    />
                )}
                <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                        <Button variant='secondary'>
                            <SlidersHorizontal className='k-icon k-icon--sm' />
                            {t.layers}
                            {layers.length > 0 && <span className='k-seg__count'>{layers.length}</span>}
                        </Button>
                    </DropdownMenuTrigger>
                    <MenuContent align='start'>
                        {LAYERS.map(({layer, icon: Icon, label}) => (
                            <CheckItem
                                key={layer}
                                checked={layers.includes(layer)}
                                keepOpen
                                onSelect={() => toggle(layer)}
                            >
                                <Icon className='k-icon' />
                                {label}
                            </CheckItem>
                        ))}
                    </MenuContent>
                </DropdownMenu>
                <div className='k-input-icon tp-find'>
                    <Search className='k-icon' />
                    <input
                        type='search'
                        className='k-input'
                        value={q}
                        placeholder={find}
                        aria-label={find}
                        onChange={(e) => setQ(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && matches?.[0]) setPicked(matches[0].id)
                        }}
                    />
                </div>
            </div>
            <section
                ref={card}
                className='k-card tp-graph'
                aria-label={t.toolbar}
                style={{'--tp-h': `max(${node ? 600 : 360}px, ${height})`} as CSSProperties}
                onKeyDown={(e) => {
                    if (e.key === 'Escape') setPicked(null)
                }}
            >
                <div
                    ref={pane}
                    className='tp-pane'
                >
                    <ReactFlow
                        // A new set of layers starts a new view; a selection keeps it.
                        key={`${shown?.join() ?? ''}|${layers.join()}`}
                        nodes={nodes}
                        edges={edges}
                        nodeTypes={NODE_TYPES}
                        edgeTypes={EDGE_TYPES}
                        fitView
                        fitViewOptions={FIT}
                        minZoom={0.4}
                        maxZoom={1.5}
                        nodesConnectable={false}
                        nodesFocusable={false}
                        edgesFocusable={false}
                        elementsSelectable={false}
                        proOptions={{hideAttribution: true}}
                        onPaneClick={() => setPicked(null)}
                    >
                        <Background
                            variant={BackgroundVariant.Dots}
                            gap={20}
                            size={2}
                            color='rgb(var(--tp-ink) / 0.07)'
                            bgColor='var(--mz-bg-2)'
                        />
                        <Refit on={`${Math.round(size.w)}x${Math.round(size.h)}|${graph.width}x${graph.height}`} />
                        {overflows && (
                            <MiniMap
                                position='top-right'
                                pannable
                                zoomable
                                bgColor='var(--mz-surface)'
                                maskColor='rgb(var(--tp-ink) / 0.04)'
                                maskStrokeColor='var(--k-primary-line)'
                                nodeBorderRadius={4}
                                nodeColor={(n) =>
                                    (n as PillNode).data.fig?.tone === 'bad'
                                        ? 'var(--mz-danger)'
                                        : (n as PillNode).data.fig?.tone === 'warn'
                                          ? 'var(--mz-warning)'
                                          : (n as PillNode).data.fig?.tone === 'info'
                                            ? 'var(--mz-info)'
                                            : 'rgb(var(--tp-ink) / 0.18)'
                                }
                                style={{
                                    width: 168,
                                    height: 104,
                                    borderRadius: 8,
                                    boxShadow: 'inset 0 0 0 1px var(--mz-border)',
                                }}
                            />
                        )}
                        <div className='tp-over tp-over--legend'>
                            <Legend
                                aria-label={t.legend}
                                items={legendOf(graph.edges)}
                            />
                        </div>
                        <GraphControls />
                    </ReactFlow>
                </div>
                {node && (
                    <Inspector
                        node={node}
                        topology={topology}
                        machines={machines}
                        drawn={drawn}
                        group={shown?.length === 1 ? (shown[0] ?? '') : ''}
                        onGroup={(g) => setShown([g])}
                        onSelect={select}
                        onClose={() => setPicked(null)}
                    />
                )}
            </section>
        </>
    )
}

/** A CDN's line, said: its kind's style and what it fetches from its machine, and faded while paused. */
function frontTip(nodes: GraphNode[], e: GraphEdge): string {
    const cdn = nodes.find((n) => n.id === e.source)
    const of = nodes.find((n) => n.id === e.target)
    const said = t.cdnEdge[e.state as 'site' | 'door'](cdn ? nameOf(cdn) : '', of ? nameOf(of) : '')
    return e.muted ? `${said} ${t.cdnEdgePaused}` : said
}

/** Client machines and pools: neither is a node, so one quiet card of rows below the graph. */
function Also({topology}: {topology: Topology}) {
    const clients = Object.entries(topology.clients)
    const pools = Object.entries(topology.pools)
    if (!clients.length && !pools.length) return null
    return (
        <>
            <SectionHeader
                title={t.also}
                meta={t.alsoMeta}
            />
            <Card>
                <RowList className='tp-also'>
                    {clients.map(([name, device]) => (
                        <Row
                            key={`client:${name}`}
                            icon={Monitor}
                            title={name}
                            meta={t.client(device)}
                        />
                    ))}
                    {pools.map(([name, members]) => (
                        <Row
                            key={`pool:${name}`}
                            icon={Smartphone}
                            title={name}
                            meta={t.pool(members.join(', '))}
                        />
                    ))}
                </RowList>
            </Card>
        </>
    )
}
