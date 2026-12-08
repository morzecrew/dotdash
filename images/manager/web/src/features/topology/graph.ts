import dagre from '@dagrejs/dagre'

import type {Cdn} from '@/features/cdns/api'
import {exitLine, exitTitle, figure} from '@/features/cleanip/exit'
import {cdnLabel, pct} from '@/features/cdns/model'
import type {Machine, Reading} from '@/features/machines/api'
import {busyWord, waitsFor} from '@/features/machines/health'
import type {Schemas} from '@/shared/api/client'
import {cdnNamer, pathLabel, type CdnRef} from '@/shared/cdn'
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
    /** A server's line; aside: not the line its exit was found through, whose exit is its own node. */
    | {id: string; kind: 'upstream'; server: string; tag: string; upstream: Upstream; aside: boolean}
    /** An exit address, every server whose line leaves there meeting at it: what sites see. */
    | {id: string; kind: 'exit'; ip: string; servers: Server[]}
    /** A CDN in front of a relay or server, as its node lists it; view: the CDNs page's row, its state and readings. */
    | {id: string; kind: 'cdn'; of: string; cdn: CdnRef & {id: string}; view?: Cdn; paused: boolean}

/**
 * live, down, refused, starting, absent: a relay's own last word on a group, waits where it is down as the group's
 * servers are themselves (machines/health waitsFor); via: a relay through another; serves:
 * a group's server, down when that server is; watch: a canary's target, blocked when its reading there fails a path;
 * up and gone: a server's upstream line answering or not, aside one answering that its exit doesn't leave through;
 * site and door: a CDN to its machine, by its kind.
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
    /** site and door: its CDN is paused. */
    muted?: boolean
}

export type Positioned = GraphNode & {x: number; y: number; width: number; height: number}

/** Which parts to draw: some groups' chains or all, and the canaries, upstream lines and CDNs beside the machines. */
export type Layers = {groups?: string[]; canaries?: boolean; upstreams?: boolean; cdns?: boolean}

export type Machines = Map<string, Machine>

type Options = {
    /** The fleet's rows: a server down turns its line down, a canary's readings turn its watch blocked. */
    machines?: Machines
    /** Each pill's width, measured from its text; an estimate when not given. */
    width?: (n: GraphNode) => number
    /** The space between ranks: the page stretches it to fill the pane. */
    ranksep?: number
    /** The CDNs page's rows, by which a CDN's pill reads its state; drawn without, it reads none. */
    cdns?: Cdn[]
}

/** Every machine is one pill, 40 px; a CDN a smaller one. */
export const HEIGHT = 40
export const CDN_HEIGHT = 32
export const RANKSEP = 90
const NODESEP = 24

export const nameOf = (n: GraphNode) =>
    n.kind === 'relay'
        ? n.relay.name
        : n.kind === 'server'
          ? n.server.name
          : n.kind === 'upstream'
            ? n.aside
                ? `${n.server} · ${n.tag}`
                : n.tag
            : n.kind === 'exit'
              ? ((n.servers[0] && exitTitle(n.servers[0])) ?? n.ip)
              : n.kind === 'cdn'
                ? cdnLabel({name: n.view ? n.view.name : n.cdn.name, hosts: n.cdn.hosts})
                : n.name

/** What Find matches a node by: its name, a CDN's hosts too, an exit its servers too. */
export const findsBy = (n: GraphNode) =>
    n.kind === 'cdn'
        ? [nameOf(n), ...n.cdn.hosts]
        : n.kind === 'exit'
          ? [n.ip, ...n.servers.map((s) => s.name)]
          : [nameOf(n)]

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
 * The network left to right: canaries when asked, then CDNs when asked, each a column of their own, then relays (a
 * relay through another before it), the server groups each carries devices to, the servers of each group, their
 * upstream lines when asked. The machines laid out by dagre in ranks, so a chain reads in order. Some groups narrow it
 * to their chains.
 */
export function buildGraph(
    t: Topology,
    layers: Layers = {},
    {machines, width = (n) => 120 + nameOf(n).length * 4, ranksep = RANKSEP, cdns = []}: Options = {},
): {nodes: Positioned[]; edges: GraphEdge[]; width: number; height: number} {
    const only = layers.groups
    const relays = only ? relaysOf(t, only) : null
    const keptRelays = t.relays.filter((r) => !relays || relays.has(r.name))
    const keptServers = t.servers.filter((s) => !only || only.includes(s.group))
    const keptGroups = t.groups.filter((g) => !only || only.includes(g))
    const kept = new Set([...keptRelays.map((r) => r.name), ...keptServers.map((s) => s.name)])

    const views = new Map(cdns.map((c) => [c.id, c]))
    // Each machine's CDNs the manager holds (a host its relay reports alone has no page, and is in its Entry).
    const fronts = (of: string, refs: CdnRef[] = []) =>
        refs.flatMap((cdn) => {
            if (!cdn.id) return []
            const view = views.get(cdn.id)
            return [
                {
                    id: `cdn:${cdn.id}`,
                    kind: 'cdn' as const,
                    of,
                    cdn: {...cdn, id: cdn.id},
                    view,
                    paused: view ? view.paused : !!cdn.paused,
                },
            ]
        })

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
        // A server's exit, one node per address however many servers leave there; its other lines stay its own.
        ...(layers.upstreams ? exits(keptServers) : []),
        ...(layers.upstreams
            ? keptServers.flatMap((s) => {
                  const line = s.exit_ip ? exitLine(s) : null
                  return Object.entries(s.upstreams ?? {})
                      .filter(([tag]) => tag !== line)
                      .map(([tag, upstream]) => ({
                          id: `upstream:${s.name}/${tag}`,
                          kind: 'upstream' as const,
                          server: s.name,
                          tag,
                          upstream,
                          aside: !!s.exit_ip,
                      }))
              })
            : []),
        ...(layers.cdns
            ? [
                  ...keptRelays.flatMap((r) => fronts(r.name, r.cdns)),
                  ...keptServers.flatMap((s) => fronts(s.name, s.cdns)),
              ]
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
                state: legState(l, machines),
            })),
        ]),
        ...keptServers.map((s) => ({
            id: `serves:${s.group}>${s.name}`,
            source: `group:${s.group}`,
            target: `server:${s.name}`,
            state: s.burnt || machines?.get(s.name)?.down ? 'down' : 'serves',
        })),
        ...nodes.flatMap((n): GraphEdge[] =>
            n.kind === 'upstream'
                ? [
                      {
                          id: `line:${n.server}>${n.tag}`,
                          source: `server:${n.server}`,
                          target: n.id,
                          state: !n.upstream.alive ? 'gone' : n.aside ? 'aside' : 'up',
                      },
                  ]
                : n.kind === 'exit'
                  ? n.servers.map((s) => {
                        const line = exitLine(s)
                        const u = line ? s.upstreams?.[line] : undefined
                        const label = u ? lineLabel(s, u) : null
                        return {
                            id: `line:${s.name}>${n.id}`,
                            source: `server:${s.name}`,
                            target: n.id,
                            state: Object.values(s.upstreams ?? {}).some((x) => x.alive) ? 'up' : 'gone',
                            ...(label ? {label} : {}),
                        }
                    })
                  : [],
        ),
        // Into its machine from the left, the devices' side: devices → CDN → relay reads left to right.
        ...nodes.flatMap((n): GraphEdge[] =>
            n.kind === 'cdn'
                ? [{id: `front:${n.cdn.id}`, source: n.id, target: target(n.of), state: n.cdn.kind, muted: n.paused}]
                : [],
        ),
    ].filter((e) => ids.has(e.source) && ids.has(e.target))

    // rank: each node's rank as dagre counts them, two to a column; dagre picks them itself without.
    const layout = (
        ns: GraphNode[],
        rank?: (n: GraphNode) => number,
        constraints?: {left: string; right: string}[],
    ) => {
        const g = new dagre.graphlib.Graph()
        g.setGraph({rankdir: 'LR', nodesep: NODESEP, ranksep, marginx: 0, marginy: 0, ...(rank && {ranker: 'none'})})
        g.setDefaultEdgeLabel(() => ({}))
        // A label each: dagre writes its x and y into the one it is given.
        for (const n of ns)
            g.setNode(n.id, {
                width: width(n),
                height: n.kind === 'cdn' ? CDN_HEIGHT : HEIGHT,
                ...(rank && {rank: rank(n)}),
            })
        for (const e of edges) if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target)
        dagre.layout(g, {constraints})
        return g
    }
    // The machines first, alone. Every CDN, a relay's or a server's (devices reach both directly), then goes in a
    // column before them all, and the machines a rank on, keeping their ranks and each column's order: dagre keeps a
    // lane free for a line that crosses columns.
    const plain = nodes.filter((n) => n.kind !== 'canary' && n.kind !== 'cdn')
    const base = layout(plain)
    const placed = plain.map((n) => ({id: n.id, ...base.node(n.id)})).sort((a, b) => a.x - b.x || a.y - b.y)
    const g = nodes.some((n) => n.kind === 'cdn')
        ? layout(
              nodes.filter((n) => n.kind !== 'canary'),
              (n) => (n.kind === 'cdn' ? 0 : (base.node(n.id).rank ?? 0) + 2),
              placed.slice(1).flatMap((n, i) => (placed[i]?.x === n.x ? [{left: placed[i].id, right: n.id}] : [])),
          )
        : base

    // The canaries' column, first and theirs alone, a rank before the rest, so every line of theirs runs left to
    // right: each as near as the others leave it to the mean height of what it watches. The rest stays where it was.
    const column = nodes
        .filter((n) => n.kind === 'canary')
        .map((n) => ({
            id: n.id,
            width: width(n),
            height: HEIGHT,
            y: mean(edges.filter((e) => e.source === n.id).map((e) => g.node(e.target).y)),
        }))
    const wide = Math.max(0, ...column.map((c) => c.width))
    const left = column.length ? wide + ranksep : 0
    const tops = stack(column)
    const boxes = new Map(column.map((c, i) => [c.id, {...c, x: (wide - c.width) / 2, y: tops[i] ?? 0}]))
    const {width: across = 0, height: down = 0} = g.graph()
    const top = Math.min(0, ...tops)
    const bottom = Math.max(down, ...tops.map((t) => t + HEIGHT))
    // A canary reading a CDN: its line to the CDN, blocked where a reading of one of its hosts failed.
    const reads = nodes.flatMap((n): GraphEdge[] => {
        if (n.kind !== 'cdn' || !n.view) return []
        const by = new Map<string, NonNullable<Cdn['seen']>>()
        for (const s of n.view.seen ?? []) by.set(s.canary, [...(by.get(s.canary) ?? []), s])
        return [...by]
            .filter(([canary]) => ids.has(`canary:${canary}`))
            .map(([canary, seen]) => {
                const failed = seen.find((s) => !s.through)
                return {
                    id: `watch:${canary}>${n.id}`,
                    source: `canary:${canary}`,
                    target: n.id,
                    state: failed ? 'blocked' : 'watch',
                    ...(failed?.why ? {cause: failed.why} : {}),
                }
            })
    })

    return {
        nodes: nodes.map((n) => {
            const box = boxes.get(n.id)
            if (box) return {...n, ...box, y: box.y - top}
            const {x, y, width, height} = g.node(n.id)
            // dagre places centres; xyflow wants the top left corner.
            return {...n, x: x - width / 2 + left, y: y - height / 2 - top, width, height}
        }),
        edges: [...edges, ...reads],
        width: across + left,
        height: bottom - top,
    }
}

const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length

/**
 * A column's tops: each pill at the centre it wants, in that order, pushed down clear of the one above, then the whole
 * moved back by the mean push so it sits centred on what they want.
 */
function stack(column: {y: number; height: number}[]): number[] {
    const order = column.map((c, i) => ({...c, i})).sort((a, b) => a.y - b.y)
    const tops: number[] = []
    let floor = -Infinity
    for (const c of order) {
        floor = Math.max(c.y - c.height / 2, floor)
        tops[c.i] = floor
        floor += c.height + NODESEP
    }
    const back = mean(order.map((c) => (tops[c.i] ?? 0) - (c.y - c.height / 2)))
    return tops.map((t) => t - back)
}

/** The exit nodes: one per address the kept servers' facts name, with every server that leaves there. */
function exits(servers: Server[]): GraphNode[] {
    const by = new Map<string, Server[]>()
    for (const s of servers) if (s.exit_ip) by.set(s.exit_ip, [...(by.get(s.exit_ip) ?? []), s])
    return [...by].map(([ip, at]) => ({id: `exit:${ip}`, kind: 'exit' as const, ip, servers: at}))
}

/**
 * The exit's line's edge label: its delay while it answers, "96 ms"; none where the server's pill says it already,
 * its fastest line's with every line up. The tag tells nothing, the panels name it.
 */
function lineLabel(s: Server, u: Upstream): string | null {
    if (!u.alive || u.delay_ms == null) return null
    const ups = Object.values(s.upstreams ?? {})
    const pill = ups.every((x) => x.alive) ? Math.min(...ups.map((x) => x.delay_ms ?? Infinity)) : null
    return u.delay_ms === pill ? null : en.topology.ms(u.delay_ms)
}

/** A pill's one figure: what is wrong first, in its tone, else the most telling number. */
export type Figure = {text: string; ms?: number; tone?: 'warn' | 'bad' | 'info'}

/** The fastest leg a relay holds to any server: the one its balancer takes. */
export function fastest(links: GroupLink[]): number | null {
    const ms = links.flatMap((l) => Object.values(l.ms ?? {}))
    return ms.length ? Math.min(...ms) : null
}

/** A relay's link to a group as drawn: waits while it is down as the group's servers are themselves (waitsFor). */
export const legState = (l: GroupLink, machines?: Machines) =>
    machines && waitsFor(l, machines.values()).length ? 'waits' : l.state

const troubled = (l: GroupLink, machines?: Machines) => ['down', 'refused'].includes(legState(l, machines))
const ms = (n: number | null | undefined): Figure | null => (n == null ? null : {text: en.topology.ms(n), ms: n})

/**
 * The figure a pill shows, in this order: burnt, down, waiting for facts, burnt for a pool, a path its canaries find
 * failing, links live, upstreams up; else a relay's fastest leg, a server's fastest upstream, a group's devices as the
 * roster has them, a canary's watches, an upstream's delay. A canary never colours: its edges do.
 */
export function figureOf(n: GraphNode, t: Topology, machines?: Machines): Figure | null {
    const tt = en.topology
    const m = machines?.get(nameOf(n))
    if (n.kind === 'relay') {
        const r = n.relay
        if (r.burnt) return {text: tt.burnt, tone: 'bad'}
        if (m?.down) return {text: tt.down, tone: 'bad'}
        const busy = busyWord(m)
        if (busy) return {text: busy, tone: 'info'}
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
        const bad = r.links.filter((l) => troubled(l, machines)).length
        const live = r.links.filter((l) => l.state === 'live').length
        if (bad) return {text: tt.live(live, r.links.length), tone: live ? 'warn' : 'bad'}
        return ms(fastest(r.links))
    }
    if (n.kind === 'server') {
        const s = n.server
        if (s.burnt) return {text: tt.burnt, tone: 'bad'}
        if (m?.down) return {text: tt.down, tone: 'bad'}
        const busy = busyWord(m)
        if (busy) return {text: busy, tone: 'info'}
        if (!s.facts) return {text: tt.waiting}
        const ups = Object.values(s.upstreams ?? {})
        const up = ups.filter((u) => u.alive).length
        if (!ups.length) return null
        if (up < ups.length) return {text: tt.up(up, ups.length), tone: up ? 'warn' : 'bad'}
        // Every one up: the fastest, as a relay shows its fastest leg.
        const delays = ups.map((u) => u.delay_ms).filter((d): d is number => d != null)
        return delays.length ? ms(Math.min(...delays)) : {text: tt.up(up, ups.length)}
    }
    if (n.kind === 'group') {
        const links = t.relays.flatMap((r) => r.links.filter((l) => l.group === n.name))
        if (links.some((l) => troubled(l, machines)) && !links.some((l) => l.state === 'live'))
            return {text: tt.noRelayLive, tone: 'bad'}
        const devices = t.devices?.[n.name]
        return devices != null ? {text: tt.devices(devices)} : null
    }
    if (n.kind === 'canary') return {text: tt.watches(n.watches.length)}
    if (n.kind === 'cdn') return cdnFigure(n.view)
    if (n.kind === 'exit') {
        const f = n.servers[0] && figure(n.servers[0])
        return f ? {text: String(f.value), ...(f.tone ? {tone: f.tone} : {})} : null
    }
    if (!n.upstream.alive) return {text: tt.down, tone: 'bad'}
    return n.aside ? {text: en.exit.noExitYet} : ms(n.upstream.delay_ms)
}

/**
 * A CDN's pill figure, toned as the CDNs page tones its state: its share through while it is read, red under its
 * line; else its state in a word, origin down and below in red, off in amber, in trial in blue, the rest muted.
 */
export function cdnFigure(view?: Cdn): Figure | null {
    if (!view) return null
    const share = pct(view.through)
    if ((view.state === 'through' || view.state === 'below') && share != null)
        return {text: `${share} %`, ...(view.state === 'below' ? {tone: 'bad' as const} : {})}
    const tone = view.state === 'down' ? 'bad' : view.state === 'off' ? 'warn' : view.state === 'trial' ? 'info' : null
    return {text: en.topology.cdnStates[view.state] ?? view.state, ...(tone ? {tone} : {})}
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
