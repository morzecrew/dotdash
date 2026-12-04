import dagre from '@dagrejs/dagre'

import type {Machine, Reading} from '@/features/machines/api'
import type {Schemas} from '@/shared/api/client'
import {cdnNamer, pathLabel} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'

import type {Topology} from './api'

type Relay = Schemas['RelayNode']
type Server = Schemas['ServerNode']
type Upstream = Schemas['Upstream']
type GroupLink = Schemas['GroupLink']

export type GraphNode =
    | {id: string; kind: 'relay'; relay: Relay; watchedBy: string[]}
    | {id: string; kind: 'group'; name: string}
    | {id: string; kind: 'server'; server: Server; watchedBy: string[]}
    | {id: string; kind: 'canary'; name: string; watches: string[]}
    | {id: string; kind: 'upstream'; server: string; tag: string; upstream: Upstream}

/**
 * live, down, refused, starting, absent: a relay's own last word on a group; via: a relay through another; serves:
 * a group's server, down when that server is; watch: a canary's target, blocked when its reading there fails a path;
 * up and gone: a server's upstream line answering or not.
 */
export type EdgeState = string

export type GraphEdge = {
    id: string
    source: string
    target: string
    state: EdgeState
    /** via: the link it goes through. */
    label?: string
    /** blocked: what stops it (sni, ip, tls, …), when the reading says. */
    cause?: string
}

export type Positioned = GraphNode & {x: number; y: number; width: number; height: number}

/** Which parts to draw: some groups' chains or all, and the canaries and upstream lines beside the machines. */
export type Layers = {groups?: string[]; canaries?: boolean; upstreams?: boolean}

export type Machines = Map<string, Machine>

type Options = {
    /** The fleet's rows: a server down turns its line down, a canary's readings turn its watch blocked. */
    machines?: Machines
    /** Each pill's width, measured from its text; an estimate when not given. */
    width?: (n: GraphNode) => number
    /** The space between ranks: the page stretches it to fill the pane. */
    ranksep?: number
}

/** Every node is one pill, 40 px. */
export const HEIGHT = 40
export const RANKSEP = 90
const NODESEP = 24

export const nameOf = (n: GraphNode) =>
    n.kind === 'relay' ? n.relay.name : n.kind === 'server' ? n.server.name : n.kind === 'upstream' ? n.tag : n.name

/** A reading that finds a path through false or names what blocks it. */
export const blocks = (r: Reading) => !!r.blocked_by || Object.values(r.paths ?? {}).some((through) => !through)

/** The relays that lead to these groups, the via chains before them included. */
function relaysOf(t: Topology, groups: string[]): Set<string> {
    const keep = new Set(t.relays.filter((r) => r.links.some((l) => groups.includes(l.group))).map((r) => r.name))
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

/** What a canary sees of a target: its first reading there that blocks, if any. */
function blockOf(machines: Machines | undefined, canary: string, target: string): Reading | undefined {
    const readings = machines?.get(canary)?.readings ?? {}
    return Object.entries(readings).find(([key, r]) => key.split('@')[0] === target && blocks(r))?.[1]
}

/**
 * The network left to right: canaries when asked, relays (a relay through another before it), the server groups
 * each carries devices to, the servers of each group, their upstream lines when asked. Laid out by dagre in ranks,
 * so a chain reads in order. Some groups narrow it to their chains.
 */
export function buildGraph(
    t: Topology,
    layers: Layers = {},
    {machines, width = (n) => 120 + nameOf(n).length * 4, ranksep = RANKSEP}: Options = {},
): {nodes: Positioned[]; edges: GraphEdge[]; width: number; height: number} {
    const only = layers.groups
    const relays = only ? relaysOf(t, only) : null
    const keptRelays = t.relays.filter((r) => !relays || relays.has(r.name))
    const keptServers = t.servers.filter((s) => !only || only.includes(s.group))
    const keptGroups = t.groups.filter((g) => !only || only.includes(g))
    const kept = new Set([...keptRelays.map((r) => r.name), ...keptServers.map((s) => s.name)])

    const watchers = new Map<string, string[]>()
    for (const [canary, watched] of Object.entries(t.canaries))
        for (const name of watched) watchers.set(name, [...(watchers.get(name) ?? []), canary])

    const nodes: GraphNode[] = [
        ...(layers.canaries
            ? Object.entries(t.canaries)
                  .filter(([, watched]) => watched.some((w) => kept.has(w)))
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
                ? n.watches.map((w): GraphEdge => {
                      const block = blockOf(machines, n.name, w)
                      return {
                          id: `watch:${n.name}>${w}`,
                          source: n.id,
                          target: target(w),
                          state: block ? 'blocked' : 'watch',
                          ...(block?.blocked_by ? {cause: block.blocked_by} : {}),
                      }
                  })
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
            state: s.burnt || machines?.get(s.name)?.down ? 'down' : 'serves',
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
    g.setGraph({rankdir: 'LR', nodesep: NODESEP, ranksep, marginx: 0, marginy: 0})
    g.setDefaultEdgeLabel(() => ({}))
    // A label each: dagre writes its x and y into the one it is given.
    for (const n of nodes) g.setNode(n.id, {width: width(n), height: HEIGHT})
    for (const e of edges) g.setEdge(e.source, e.target)
    dagre.layout(g)
    const size = g.graph()

    return {
        nodes: nodes.map((n) => {
            const {x, y, width, height} = g.node(n.id)
            // dagre places centres; xyflow wants the top left corner.
            return {...n, x: x - width / 2, y: y - height / 2, width, height}
        }),
        edges,
        width: size.width ?? 0,
        height: size.height ?? 0,
    }
}

/** A pill's one figure: what is wrong first, in its tone, else the most telling number. */
export type Figure = {text: string; ms?: number; tone?: 'warn' | 'bad'}

/** The fastest leg a relay holds to any server: the one its balancer takes. */
export function fastest(links: GroupLink[]): number | null {
    const ms = links.flatMap((l) => Object.values(l.ms ?? {}))
    return ms.length ? Math.min(...ms) : null
}

const troubled = (l: GroupLink) => l.state === 'down' || l.state === 'refused'
const ms = (n: number | null | undefined): Figure | null => (n == null ? null : {text: en.topology.ms(n), ms: n})

/**
 * The figure a pill shows, in this order: burnt, down, waiting for facts, burnt for a pool, a path its canaries find
 * failing, links live, upstreams up; else a relay's fastest leg, a group's devices, a canary's watches, an upstream's
 * delay. A canary never colours: its edges do.
 */
export function figureOf(n: GraphNode, t: Topology, machines?: Machines): Figure | null {
    const tt = en.topology
    const m = machines?.get(nameOf(n))
    if (n.kind === 'relay') {
        const r = n.relay
        if (r.burnt) return {text: tt.burnt, tone: 'bad'}
        if (m?.down) return {text: tt.down, tone: 'bad'}
        if (!r.facts) return {text: tt.waiting}
        if (r.burnt_for?.length) return {text: tt.burntFor(r.burnt_for.join(', ')), tone: 'warn'}
        const failing = Object.entries(m?.paths ?? {}).filter(([, s]) => s !== 'ok')
        if (failing.length)
            return {
                text:
                    failing.length === 1
                        ? tt.blocked(pathLabel(failing[0]?.[0] ?? '', cdnNamer(machines?.values() ?? [])))
                        : tt.pathsBlocked(failing.length),
                tone: 'warn',
            }
        const bad = r.links.filter(troubled).length
        const live = r.links.filter((l) => l.state === 'live').length
        if (bad) return {text: tt.live(live, r.links.length), tone: live ? 'warn' : 'bad'}
        return ms(fastest(r.links))
    }
    if (n.kind === 'server') {
        const s = n.server
        if (s.burnt) return {text: tt.burnt, tone: 'bad'}
        if (m?.down) return {text: tt.down, tone: 'bad'}
        if (!s.facts) return {text: tt.waiting}
        const ups = Object.values(s.upstreams ?? {})
        const up = ups.filter((u) => u.alive).length
        if (!ups.length) return null
        return {text: tt.up(up, ups.length), ...(up < ups.length ? {tone: up ? 'warn' : 'bad'} : {})}
    }
    if (n.kind === 'group') {
        const links = t.relays.flatMap((r) => r.links.filter((l) => l.group === n.name))
        if (links.some(troubled) && !links.some((l) => l.state === 'live')) return {text: tt.noRelayLive, tone: 'bad'}
        // Every relay lists the same devices for a group: the longest list is the group's.
        const devices = links.map((l) => l.devices).filter((d): d is number => d != null)
        return devices.length ? {text: tt.devices(Math.max(...devices))} : null
    }
    if (n.kind === 'canary') return {text: tt.watches(n.watches.length)}
    return n.upstream.alive ? ms(n.upstream.delay_ms) : {text: tt.down, tone: 'bad'}
}

/** How many ranks the layout has: the columns of centres dagre lined up. */
export const ranksOf = (nodes: Positioned[]) => new Set(nodes.map((n) => Math.round(n.x + n.width / 2))).size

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
