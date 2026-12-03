import dagre from '@dagrejs/dagre'

import type {Schemas} from '@/shared/api/client'

import type {Topology} from './api'

type Relay = Schemas['RelayNode']
type Server = Schemas['ServerNode']
type Upstream = Schemas['Upstream']

export type GraphNode =
    | {id: string; kind: 'relay'; relay: Relay; watchedBy: string[]}
    | {id: string; kind: 'group'; name: string}
    | {id: string; kind: 'server'; server: Server; watchedBy: string[]}
    | {id: string; kind: 'canary'; name: string; watches: string[]}
    | {id: string; kind: 'upstream'; server: string; tag: string; upstream: Upstream}

/**
 * live, down, refused, starting, absent: a relay's own last word on a group; via: a relay through another; serves:
 * a group's server; watch: a canary's target; up and gone: a server's upstream line answering or not.
 */
export type EdgeState = string

export type GraphEdge = {id: string; source: string; target: string; state: EdgeState; label?: string}

export type Positioned = GraphNode & {x: number; y: number; width: number; height: number}

/** Which parts to draw: one group's chain or all, and the canaries and upstream lines beside the machines. */
export type Layers = {group?: string; canaries?: boolean; upstreams?: boolean}

/** Every node is one pill: an icon, a name, a dot and one figure. */
export const HEIGHT = 40
const WIDTH: Record<GraphNode['kind'], number> = {relay: 210, group: 170, server: 210, canary: 180, upstream: 170}

/** The relays that lead to a group, the via chains before them included. */
function relaysOf(t: Topology, group: string): Set<string> {
    const keep = new Set(t.relays.filter((r) => r.links.some((l) => l.group === group)).map((r) => r.name))
    // A relay through another: the one in front belongs to the chain too.
    for (let grown = true; grown;) {
        grown = false
        for (const r of t.relays)
            if (!keep.has(r.name) && r.via.some((v) => keep.has(v))) {
                keep.add(r.name)
                grown = true
            }
    }
    return keep
}

/**
 * The network left to right: canaries when asked, relays (a relay through another before it), the server groups
 * each carries devices to, the servers of each group, their upstream lines when asked. Laid out by dagre in ranks,
 * so a chain reads in order. One group narrows it to that group's chain.
 */
export function buildGraph(t: Topology, layers: Layers = {}): {nodes: Positioned[]; edges: GraphEdge[]} {
    const relays = layers.group ? relaysOf(t, layers.group) : null
    const keptRelays = t.relays.filter((r) => !relays || relays.has(r.name))
    const keptServers = t.servers.filter((s) => !layers.group || s.group === layers.group)
    const keptGroups = t.groups.filter((g) => !layers.group || g === layers.group)
    const machines = new Set([...keptRelays.map((r) => r.name), ...keptServers.map((s) => s.name)])

    const watchers = new Map<string, string[]>()
    for (const [canary, watched] of Object.entries(t.canaries))
        for (const name of watched) watchers.set(name, [...(watchers.get(name) ?? []), canary])

    const nodes: GraphNode[] = [
        ...(layers.canaries
            ? Object.entries(t.canaries)
                  .filter(([, watched]) => watched.some((w) => machines.has(w)))
                  .map(([name, watches]) => ({id: `canary:${name}`, kind: 'canary' as const, name, watches}))
            : []),
        ...keptRelays.map((relay) => ({
            id: `relay:${relay.name}`,
            kind: 'relay' as const,
            relay,
            watchedBy: watchers.get(relay.name) ?? [],
        })),
        ...keptGroups.map((name) => ({id: `group:${name}`, kind: 'group' as const, name})),
        ...keptServers.map((server) => ({
            id: `server:${server.name}`,
            kind: 'server' as const,
            server,
            watchedBy: watchers.get(server.name) ?? [],
        })),
        ...(layers.upstreams
            ? keptServers.flatMap((s) =>
                  Object.entries(s.upstreams ?? {}).map(([tag, upstream]) => ({
                      id: `upstream:${s.name}/${tag}`,
                      kind: 'upstream' as const,
                      server: s.name,
                      tag,
                      upstream,
                  })),
              )
            : []),
    ]
    const ids = new Set(nodes.map((n) => n.id))
    const target = (name: string) =>
        ids.has(`relay:${name}`) ? `relay:${name}` : ids.has(`server:${name}`) ? `server:${name}` : ''
    const edges: GraphEdge[] = [
        ...nodes.flatMap((n) =>
            n.kind === 'canary'
                ? n.watches.map((w) => ({id: `watch:${n.name}>${w}`, source: n.id, target: target(w), state: 'watch'}))
                : [],
        ),
        ...keptRelays.flatMap((r) => [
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
        ...keptServers.map((s) => ({
            id: `serves:${s.group}>${s.name}`,
            source: `group:${s.group}`,
            target: `server:${s.name}`,
            state: 'serves',
        })),
        ...nodes.flatMap((n) =>
            n.kind === 'upstream'
                ? [
                      {
                          id: `line:${n.server}>${n.tag}`,
                          source: `server:${n.server}`,
                          target: n.id,
                          state: n.upstream.alive ? 'up' : 'gone',
                      },
                  ]
                : [],
        ),
    ].filter((e) => ids.has(e.source) && ids.has(e.target))

    const g = new dagre.graphlib.Graph()
    g.setGraph({rankdir: 'LR', nodesep: 18, ranksep: 90, marginx: 16, marginy: 16})
    g.setDefaultEdgeLabel(() => ({}))
    // A label each: dagre writes its x and y into the one it is given.
    for (const n of nodes) g.setNode(n.id, {width: WIDTH[n.kind], height: HEIGHT})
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

/**
 * A node's chain: what leads to it, followed back (relays in front, the canaries watching), and what it leads to,
 * followed on (its groups, their servers, their lines), each way on its own, so a server's chain is its relays and
 * lines but not its group's other servers.
 */
export function chainOf(edges: GraphEdge[], id: string): {nodes: Set<string>; edges: Set<string>} {
    const nodes = new Set([id])
    const kept = new Set<string>()
    const walk = (from: 'source' | 'target', to: 'source' | 'target') => {
        const seen = new Set([id])
        for (let queue = [id]; queue.length;) {
            const at = queue.shift()
            for (const e of edges)
                if (e[from] === at) {
                    kept.add(e.id)
                    nodes.add(e[to])
                    if (!seen.has(e[to])) {
                        seen.add(e[to])
                        queue.push(e[to])
                    }
                }
        }
    }
    walk('target', 'source')
    walk('source', 'target')
    return {nodes, edges: kept}
}
