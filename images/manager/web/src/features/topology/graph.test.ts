import {describe, expect, it} from 'vitest'

import type {Cdn} from '@/features/cdns/api'

import type {Topology} from './api'
import {
    buildGraph,
    cdnFigure,
    chainOf,
    CDN_HEIGHT,
    figureOf,
    findsBy,
    type GraphNode,
    HEIGHT,
    type Machines,
    ranksOf,
} from './graph'

const relay = (name: string, over: object = {}) => ({
    name,
    facts: true,
    via: [],
    via_link: '',
    spare: false,
    standby: false,
    burnt: false,
    links: [{group: 'a', state: 'live', devices: 3}],
    ...over,
})

const topology: Topology = {
    groups: ['a', 'b'],
    servers: [
        {name: 'a1', group: 'a', facts: true, burnt: false, upstreams: {'upstream-0': {alive: true, delay_ms: 40}}},
        {name: 'a2', group: 'a', facts: true, burnt: false},
        {name: 'b1', group: 'b', facts: true, burnt: false},
    ],
    relays: [
        relay('r1', {via: ['r2'], via_link: 'reality'}),
        relay('r2', {links: [{group: 'a', state: 'down'}]}),
        relay('r3', {links: [{group: 'b', state: 'live'}]}),
    ],
    canaries: {c1: ['r2', 'a1']},
    clients: {},
    pools: {},
    devices: {a: 2, b: 0},
}

describe('exits', () => {
    const exiting: Topology = {
        ...topology,
        servers: [
            {
                name: 'a1',
                group: 'a',
                facts: true,
                burnt: false,
                exit_ip: '203.0.113.7',
                upstreams: {'upstream-0': {alive: true, delay_ms: 96}},
            },
            {
                name: 'a2',
                group: 'a',
                facts: true,
                burnt: false,
                exit_ip: '203.0.113.7',
                upstreams: {'upstream-0': {alive: true, delay_ms: 120}, 'upstream-b1': {alive: true, delay_ms: 100}},
            },
            {name: 'b1', group: 'b', facts: true, burnt: false, upstreams: {'upstream-0': {alive: true, delay_ms: 41}}},
        ],
    }
    const {nodes, edges} = buildGraph(exiting, {upstreams: true})

    it('meet at one node per address, each server’s line an edge into it, its delay unless its pill says it', () => {
        expect(nodes.filter((n) => n.kind === 'exit').map((n) => n.id)).toEqual(['exit:203.0.113.7'])
        expect(edges.filter((e) => e.target === 'exit:203.0.113.7').map((e) => [e.source, e.label])).toEqual([
            ['server:a1', undefined],
            ['server:a2', '120 ms'],
        ])
        expect(findsBy(nodes.find((n) => n.kind === 'exit') as GraphNode)).toEqual(['203.0.113.7', 'a1', 'a2'])
    })

    it('leave a server’s other lines its own, dashed, and a server with no exit its lines as they are', () => {
        const aside = nodes.find((n) => n.id === 'upstream:a2/upstream-b1') as GraphNode
        expect(aside).toMatchObject({kind: 'upstream', aside: true})
        expect(figureOf(aside, exiting)).toEqual({text: 'no exit yet'})
        expect(edges.find((e) => e.target === aside.id)).toMatchObject({state: 'aside'})
        expect(nodes.find((n) => n.id === 'upstream:b1/upstream-0')).toMatchObject({aside: false})
        expect(nodes.some((n) => n.id === 'upstream:a1/upstream-0')).toBe(false)
    })
})

describe('buildGraph', () => {
    const {nodes, edges} = buildGraph(topology)
    const x = (id: string) => nodes.find((n) => n.id === id)?.x ?? NaN

    it('runs left to right: a relay through another, the relays, their group, its servers', () => {
        expect(x('relay:r1')).toBeLessThan(x('relay:r2'))
        expect(x('relay:r2')).toBeLessThan(x('group:a'))
        expect(x('group:a')).toBeLessThan(x('server:a1'))
    })

    it('colours each relay-to-group edge by the relay’s own word, and marks the watched', () => {
        expect(edges.filter((e) => e.source.startsWith('relay:r1') || e.source === 'relay:r2')).toEqual([
            expect.objectContaining({id: 'via:r1>r2', state: 'via', label: 'reality'}),
            expect.objectContaining({id: 'link:r1>a', state: 'live'}),
            expect.objectContaining({id: 'link:r2>a', state: 'down'}),
        ])
        expect(nodes.find((n) => n.id === 'relay:r2')).toMatchObject({watchedBy: ['c1']})
    })

    it('draws every node as a pill of one height, and no canary or line unless asked', () => {
        expect(new Set(nodes.map((n) => n.height))).toEqual(new Set([HEIGHT]))
        expect(nodes.some((n) => n.kind === 'canary' || n.kind === 'upstream')).toBe(false)
    })

    it('adds the canaries and the upstream lines as layers', () => {
        const layered = buildGraph(topology, {canaries: true, upstreams: true})
        expect(layered.edges.filter((e) => e.state === 'watch').map((e) => e.target)).toEqual(['relay:r2', 'server:a1'])
        expect(layered.edges.find((e) => e.target === 'upstream:a1/upstream-0')).toMatchObject({
            source: 'server:a1',
            state: 'up',
        })
    })

    it('puts the canaries in a first column of their own, no gap after it, and leaves the machines where they were', () => {
        const layered = buildGraph(topology, {canaries: true})
        const c1 = layered.nodes.find((n) => n.id === 'canary:c1')
        const rest = layered.nodes.filter((n) => n.kind !== 'canary')
        expect(rest.every((n) => c1 && c1.x + c1.width < n.x)).toBe(true)
        expect(ranksOf(layered.nodes)).toBe(ranksOf(nodes) + 1)
        const dx = x('relay:r1') - (rest.find((n) => n.id === 'relay:r1')?.x ?? NaN)
        const dy = (nodes[0]?.y ?? NaN) - (rest[0]?.y ?? NaN)
        expect(rest.map((n) => [n.id, n.x + dx, n.y + dy])).toEqual(nodes.map((n) => [n.id, n.x, n.y]))
    })

    it('narrows to some groups: their relays and the relays in front of them, their servers', () => {
        const ids = buildGraph(topology, {groups: ['a'], canaries: true}).nodes.map((n) => n.id)
        expect(ids.sort()).toEqual(['canary:c1', 'group:a', 'relay:r1', 'relay:r2', 'server:a1', 'server:a2'])
        expect(buildGraph(topology, {groups: ['a', 'b']}).nodes).toHaveLength(buildGraph(topology).nodes.length)
        expect(buildGraph(topology, {groups: ['b'], canaries: true}).nodes.map((n) => n.id)).toEqual([
            'relay:r3',
            'group:b',
            'server:b1',
        ])
    })

    it('draws no edge to a node it does not have', () => {
        const lone = buildGraph({...topology, groups: [], servers: []})
        expect(lone.edges.map((e) => e.id)).toEqual(['via:r1>r2'])
    })
})

describe('chainOf', () => {
    const {edges} = buildGraph(topology, {canaries: true, upstreams: true})

    it('follows a server back to its group, relays and their watchers, and on to its lines, not its siblings', () => {
        const chain = chainOf(edges, 'server:a1')
        expect([...chain.nodes].sort()).toEqual([
            'canary:c1',
            'group:a',
            'relay:r1',
            'relay:r2',
            'server:a1',
            'upstream:a1/upstream-0',
        ])
        expect(chain.edges.has('serves:a>a2')).toBe(false)
    })

    it('follows a relay on to its groups and their servers, and back to the relay in front', () => {
        const chain = chainOf(edges, 'relay:r2')
        expect(chain.nodes.has('relay:r1')).toBe(true)
        expect(chain.nodes.has('server:a2')).toBe(true)
        expect(chain.nodes.has('group:b')).toBe(false)
        expect(chain.edges.has('via:r1>r2')).toBe(true)
    })

    it('is the node alone when nothing touches it', () => {
        expect(chainOf([], 'group:z')).toEqual({nodes: new Set(['group:z']), edges: new Set()})
    })
})

describe('the problems drawn', () => {
    const machines = new Map(
        Object.entries({
            a2: {name: 'a2', kind: 'server', down: true},
            c1: {
                name: 'c1',
                kind: 'canary',
                readings: {'r2@a': {paths: {reality: false, xhttp: true}, blocked_by: 'sni'}},
            },
            r3: {name: 'r3', kind: 'relay', paths: {reality: 'failed 2x', xhttp: 'ok'}},
        }),
    ) as unknown as Machines
    const {nodes, edges} = buildGraph(topology, {canaries: true}, {machines})
    const node = (id: string) => {
        const n = nodes.find((n) => n.id === id)
        if (!n) throw new Error(`no ${id}`)
        return n
    }

    it('draws a down server’s edge down, and a watch whose reading is blocked as blocked, with why', () => {
        expect(edges.find((e) => e.id === 'serves:a>a2')).toMatchObject({state: 'down'})
        expect(edges.find((e) => e.id === 'serves:a>a1')).toMatchObject({state: 'serves'})
        expect(edges.find((e) => e.id === 'watch:c1>r2')).toMatchObject({state: 'blocked', cause: 'sni'})
        expect(edges.find((e) => e.id === 'watch:c1>a1')).toMatchObject({state: 'watch'})
    })

    it('puts the worst on the pill: a blocked path in amber, a group with no relay live in red', () => {
        expect(figureOf(node('relay:r3'), topology, machines)).toMatchObject({text: 'reality blocked', tone: 'warn'})
        expect(figureOf(node('server:a2'), topology, machines)).toMatchObject({tone: 'bad'})
        expect(figureOf(node('group:b'), topology, machines)?.tone).toBeUndefined()
    })

    it('counts a group’s devices as the roster has them, and shows a server’s fastest upstream once all are up', () => {
        // r1 lists 3 for a, its canaries included: the roster's 2 are the group's.
        expect(figureOf(node('group:a'), topology, machines)).toMatchObject({text: '2 devices'})
        expect(figureOf(node('server:a1'), topology, machines)).toMatchObject({text: '40 ms', ms: 40})
        const two = {
            ...topology,
            servers: [
                {
                    name: 'a1',
                    group: 'a',
                    facts: true,
                    burnt: false,
                    upstreams: {
                        'upstream-0': {alive: true, delay_ms: 40},
                        'upstream-1': {alive: false},
                    },
                },
            ],
        }
        const a1 = buildGraph(two as Topology).nodes.find((n) => n.id === 'server:a1')
        expect(a1 && figureOf(a1, two as Topology, machines)).toMatchObject({text: '1/2 up', tone: 'warn'})
    })
})

describe('CDNs', () => {
    const site = (id: string, name: string | null, hosts: string[]) => ({id, name, kind: 'site' as const, hosts})
    const fronted: Topology = {
        ...topology,
        servers: topology.servers.map((s) =>
            s.name === 'a1' ? {...s, cdns: [site('cdn_s', null, ['s.edge.example.net'])]} : s,
        ),
        relays: topology.relays.map((r) =>
            r.name === 'r2'
                ? {
                      ...r,
                      cdns: [
                          site('cdn_a', 'edge-a', ['q0.edge.example.net', 'q1.edge.example.net']),
                          {id: 'cdn_g', name: 'gw', kind: 'door' as const, hosts: ['gw7.gateway.example.org']},
                          site('cdn_b', 'edge-b', ['q2.edge.example.net']),
                          // A host r2 reports that no CDN holds: no page to open, so no pill.
                          {kind: 'site' as const, hosts: ['q9.cdn.example.net']},
                      ],
                  }
                : r,
        ),
    }
    const view = (id: string, over: Partial<Cdn> = {}): Cdn => ({
        id,
        kind: 'site',
        of: 'r2',
        of_kind: 'relay',
        hosts: [],
        paused: false,
        state: 'through',
        through: 0.92,
        line: 80,
        live: true,
        changed: false,
        ...over,
    })
    const cdns = [
        view('cdn_a', {name: 'edge-a'}),
        view('cdn_g', {kind: 'door', paused: true, state: 'paused', through: null}),
    ]
    const plain = buildGraph(fronted)
    const shown = buildGraph(fronted, {cdns: true}, {cdns})
    const at = (id: string) => {
        const n = shown.nodes.find((n) => n.id === id)
        if (!n) throw new Error(`no ${id}`)
        return n
    }

    it('draws none unless asked, and no pill for a host no CDN holds', () => {
        expect(plain.nodes.some((n) => n.kind === 'cdn')).toBe(false)
        expect(shown.nodes.filter((n) => n.kind === 'cdn').map((n) => n.id)).toEqual([
            'cdn:cdn_a',
            'cdn:cdn_g',
            'cdn:cdn_b',
            'cdn:cdn_s',
        ])
    })

    it('puts each on the devices’ side of its machine, a smaller pill, its line solid or dashed by its kind', () => {
        expect(at('cdn:cdn_a').x + at('cdn:cdn_a').width).toBeLessThan(at('relay:r2').x)
        expect(at('cdn:cdn_s').x + at('cdn:cdn_s').width).toBeLessThan(at('server:a1').x)
        expect(at('cdn:cdn_a').height).toBe(CDN_HEIGHT)
        expect(shown.edges.filter((e) => e.id.startsWith('front:'))).toEqual([
            {id: 'front:cdn_a', source: 'cdn:cdn_a', target: 'relay:r2', state: 'site', muted: false},
            {id: 'front:cdn_g', source: 'cdn:cdn_g', target: 'relay:r2', state: 'door', muted: true},
            {id: 'front:cdn_b', source: 'cdn:cdn_b', target: 'relay:r2', state: 'site', muted: false},
            {id: 'front:cdn_s', source: 'cdn:cdn_s', target: 'server:a1', state: 'site', muted: false},
        ])
    })

    it('stacks every CDN, a server’s too, in one column before the machines, and leaves them in their order', () => {
        const stack = shown.nodes.filter((n) => n.kind === 'cdn').sort((a, b) => a.y - b.y)
        expect(stack.map((n) => n.id)).toContain('cdn:cdn_s')
        expect(new Set(stack.map((n) => n.x + n.width / 2)).size).toBe(1)
        for (let i = 1; i < stack.length; i++)
            expect(stack[i]?.y).toBeGreaterThanOrEqual((stack[i - 1]?.y ?? 0) + CDN_HEIGHT)
        const edge = Math.max(...stack.map((n) => n.x + n.width))
        expect(shown.nodes.filter((n) => n.kind !== 'cdn').every((n) => n.x > edge)).toBe(true)
        expect(ranksOf(shown.nodes)).toBe(ranksOf(plain.nodes) + 1)
        const order = (g: typeof shown) =>
            g.nodes
                .filter((n) => n.kind !== 'cdn')
                .sort((a, b) => a.x - b.x || a.y - b.y)
                .map((n) => n.id)
        expect(order(shown)).toEqual(order(plain))
        expect(buildGraph(fronted, {cdns: true}, {cdns}).nodes).toEqual(shown.nodes)
    })

    it('draws a canary’s line to each CDN it reads, blocked with why where a host failed, beside the layout', () => {
        const read = [
            view('cdn_a', {
                name: 'edge-a',
                seen: [
                    {canary: 'c1', group: 'a', host: 'q0.edge.example.net', through: true},
                    {canary: 'c1', group: 'a', host: 'q1.edge.example.net', through: false, why: 'stalled'},
                ],
            }),
            view('cdn_b', {seen: [{canary: 'c1', group: 'a', host: 'q2.edge.example.net', through: true}]}),
        ]
        const g = buildGraph(fronted, {cdns: true, canaries: true}, {cdns: read})
        expect(g.edges.filter((e) => e.target.startsWith('cdn:'))).toEqual([
            {id: 'watch:c1>cdn:cdn_a', source: 'canary:c1', target: 'cdn:cdn_a', state: 'blocked', cause: 'stalled'},
            {id: 'watch:c1>cdn:cdn_b', source: 'canary:c1', target: 'cdn:cdn_b', state: 'watch'},
        ])
        expect(buildGraph(fronted, {cdns: true}, {cdns: read}).edges.some((e) => e.state === 'watch')).toBe(false)
    })

    it('stand after the canaries’ column, so a canary’s line to one runs left to right', () => {
        const g = buildGraph(fronted, {cdns: true, canaries: true}, {cdns})
        const c1 = g.nodes.find((n) => n.id === 'canary:c1')
        expect(g.nodes.filter((n) => n.kind === 'cdn').every((n) => c1 && c1.x + c1.width < n.x)).toBe(true)
        expect(ranksOf(g.nodes)).toBe(ranksOf(shown.nodes) + 1)
    })

    it('make a column for a server’s alone, and none where there are none', () => {
        const lone = {...topology, servers: fronted.servers}
        const g = buildGraph(lone, {cdns: true}, {cdns})
        const s = g.nodes.find((n) => n.id === 'cdn:cdn_s')
        expect(g.nodes.filter((n) => n.kind === 'relay').every((n) => s && s.x + s.width < n.x)).toBe(true)
        expect(ranksOf(g.nodes)).toBe(ranksOf(buildGraph(lone).nodes) + 1)
        expect(buildGraph(topology, {cdns: true, canaries: true}, {cdns})).toEqual(
            buildGraph(topology, {canaries: true}),
        )
    })

    it('follows a CDN on to its relay’s groups, and a relay back to its CDNs', () => {
        expect(chainOf(shown.edges, 'cdn:cdn_a').nodes.has('server:a1')).toBe(true)
        expect(chainOf(shown.edges, 'relay:r2').nodes.has('cdn:cdn_g')).toBe(true)
    })

    it('is found by its name or a host, and named by its domain until it has a name', () => {
        expect(findsBy(at('cdn:cdn_a'))).toEqual(['edge-a', 'q0.edge.example.net', 'q1.edge.example.net'])
        expect(findsBy(at('cdn:cdn_s'))).toEqual(['example.net', 's.edge.example.net'])
    })

    it('shows its share through, red under its line, else its state in a word as the CDNs page tones it', () => {
        expect(cdnFigure(view('x'))).toEqual({text: '92 %'})
        expect(cdnFigure(view('x', {state: 'below', through: 0.5}))).toEqual({text: '50 %', tone: 'bad'})
        expect(cdnFigure(view('x', {state: 'off', through: 0.1}))).toEqual({text: 'off', tone: 'warn'})
        expect(cdnFigure(view('x', {state: 'trial', through: null}))).toEqual({text: 'in trial', tone: 'info'})
        expect(cdnFigure(view('x', {state: 'paused', through: null}))).toEqual({text: 'paused'})
        expect(cdnFigure(undefined)).toBeNull()
        expect(at('cdn:cdn_g')).toMatchObject({paused: true})
    })
})
