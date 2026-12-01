import {describe, expect, it} from 'vitest'

import type {Topology} from './api'
import {buildGraph} from './graph'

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
    groups: ['a'],
    servers: [{name: 'a1', group: 'a', facts: true, burnt: false}],
    relays: [relay('r1', {via: ['r2'], via_link: 'reality'}), relay('r2', {links: [{group: 'a', state: 'down'}]})],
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
        expect(edges.map((e) => [e.id, e.state])).toEqual([
            ['via:r1>r2', 'via'],
            ['link:r1>a', 'live'],
            ['link:r2>a', 'down'],
            ['serves:a>a1', 'serves'],
        ])
        expect(edges.find((e) => e.id === 'via:r1>r2')?.label).toBe('reality')
        expect(nodes.find((n) => n.id === 'relay:r2')).toMatchObject({watchedBy: ['c1']})
        expect(nodes.find((n) => n.id === 'server:a1')).toMatchObject({watchedBy: ['c1']})
    })

    it('makes a server room for its exit, for its score beside it, and for its upstreams', () => {
        const height = (over: object) =>
            buildGraph({
                ...topology,
                servers: [{name: 'a1', group: 'a', facts: true, burnt: false, ...over}],
            }).nodes.find((n) => n.id === 'server:a1')?.height ?? NaN
        expect(height({exit: '203.0.113.7'})).toBe(height({}) + 16 + 6)
        expect(height({exit: '203.0.113.7', exit_score: {risk: 66}})).toBe(height({}) + 18 + 6)
        expect(height({upstreams: {'upstream-0': {alive: true, delay_ms: 120}}})).toBe(height({}) + 16 + 6)
    })

    it('draws no edge to a node it does not have', () => {
        const lone = buildGraph({...topology, groups: [], servers: []})
        expect(lone.edges.map((e) => e.id)).toEqual(['via:r1>r2'])
    })
})
