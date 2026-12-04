import {describe, expect, it} from 'vitest'

import type {Topology} from './api'
import {buildGraph, chainOf, figureOf, HEIGHT, type Machines} from './graph'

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
}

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
})
