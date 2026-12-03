import dagre from '@dagrejs/dagre'

import type {Schemas} from '@/shared/api/client'

import type {Topology} from './api'

type Relay = Schemas['RelayNode']
type Server = Schemas['ServerNode']

export type GraphNode =
    | {id: string; kind: 'relay'; relay: Relay; watchedBy: string[]}
    | {id: string; kind: 'group'; name: string; servers: number}
    | {id: string; kind: 'server'; server: Server; watchedBy: string[]}

/** live, down, refused, starting, absent: a relay's own last word on a group; via: a relay through another. */
export type EdgeState = string

export type GraphEdge = {id: string; source: string; target: string; state: EdgeState; label?: string}

export type Positioned = GraphNode & {x: number; y: number; width: number; height: number}

const WIDTH: Record<GraphNode['kind'], number> = {relay: 250, group: 190, server: 250}
/** The heights of a node's lines as TopologyPage draws them: its padding, a title, a line, one row of chips or a badge. */
const PAD = 18
const GAP = 6
const TITLE = 24
const LINE = 16
const CHIPS = 18

/** A node's height from the lines it draws, for dagre to lay it out before it is drawn. */
function heightOf(n: GraphNode): number {
    const some = (items: unknown[] | null | undefined, height: number) => (items?.length ? [height] : [])
    const lines =
        n.kind === 'group'
            ? [LINE, TITLE]
            : n.kind === 'server'
              ? [
                    TITLE,
                    LINE,
                    // The exit, with its score as tall as a chip.
                    ...some(n.server.exit ? [1] : [], n.server.exit_score ? CHIPS : LINE),
                    // How many of its upstreams lines answer.
                    ...some(Object.keys(n.server.upstreams ?? {}), LINE),
                    ...some(n.server.serves, CHIPS),
                    ...some(n.watchedBy, LINE),
                ]
              : [
                    TITLE,
                    LINE,
                    ...some(n.relay.entries, CHIPS),
                    ...some(n.relay.off, LINE),
                    ...some(n.relay.standing_in_for ? [1] : [], LINE),
                    ...some(n.watchedBy, LINE),
                ]
    return PAD + lines.reduce((sum, h) => sum + h, 0) + GAP * (lines.length - 1)
}

/**
 * The network left to right: relays (a relay through another before it), the server groups each carries devices
 * to, the servers of each group. Laid out by dagre in ranks, so a chain of relays reads in order.
 */
export function buildGraph(t: Topology): {nodes: Positioned[]; edges: GraphEdge[]} {
    const watchers = new Map<string, string[]>()
    for (const [canary, watched] of Object.entries(t.canaries))
        for (const name of watched) watchers.set(name, [...(watchers.get(name) ?? []), canary])

    const nodes: GraphNode[] = [
        ...t.relays.map((relay) => ({
            id: `relay:${relay.name}`,
            kind: 'relay' as const,
            relay,
            watchedBy: watchers.get(relay.name) ?? [],
        })),
        ...t.groups.map((name) => ({
            id: `group:${name}`,
            kind: 'group' as const,
            name,
            servers: t.servers.filter((s) => s.group === name).length,
        })),
        ...t.servers.map((server) => ({
            id: `server:${server.name}`,
            kind: 'server' as const,
            server,
            watchedBy: watchers.get(server.name) ?? [],
        })),
    ]
    const ids = new Set(nodes.map((n) => n.id))
    const edges: GraphEdge[] = [
        ...t.relays.flatMap((r) => [
            ...r.via.map((v) => ({
                id: `via:${r.name}>${v}`,
                source: `relay:${r.name}`,
                target: `relay:${v}`,
                state: 'via',
                label: r.via_link,
            })),
            ...r.links.map((l) => ({
                id: `link:${r.name}>${l.group}`,
                source: `relay:${r.name}`,
                target: `group:${l.group}`,
                state: l.state,
            })),
        ]),
        ...t.servers.map((s) => ({
            id: `serves:${s.group}>${s.name}`,
            source: `group:${s.group}`,
            target: `server:${s.name}`,
            state: 'serves',
        })),
    ].filter((e) => ids.has(e.source) && ids.has(e.target))

    const g = new dagre.graphlib.Graph()
    g.setGraph({rankdir: 'LR', nodesep: 28, ranksep: 110, marginx: 16, marginy: 16})
    g.setDefaultEdgeLabel(() => ({}))
    // A label each: dagre writes its x and y into the one it is given.
    for (const n of nodes) g.setNode(n.id, {width: WIDTH[n.kind], height: heightOf(n)})
    for (const e of edges) g.setEdge(e.source, e.target)
    dagre.layout(g)

    return {
        nodes: nodes.map((n) => {
            const {x, y, width, height} = g.node(n.id)
            // dagre places centres; xyflow wants the top left corner.
            return {...n, x: x - width / 2, y: y - height / 2, width, height}
        }),
        edges,
    }
}
