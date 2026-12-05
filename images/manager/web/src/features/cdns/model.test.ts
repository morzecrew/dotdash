import {describe, expect, it} from 'vitest'

import type {Machine} from '@/features/machines/api'
import {throughSteps, type History} from '@/features/machines/history'

import type {Cdn} from './api'
import {hostsBody, hostsOk} from './CdnDialogs'
import {
    cdnLabel,
    countParts,
    edgesText,
    lastReading,
    origins,
    parseEdges,
    parseExtra,
    setupSteps,
    stateOf,
} from './model'

const cdn = (over: Partial<Cdn>): Cdn => ({
    id: 'cdn_0000000a',
    kind: 'site',
    of: 'r1',
    of_kind: 'relay',
    hosts: [],
    paused: false,
    state: 'through',
    line: 80,
    live: true,
    changed: false,
    ...over,
})

describe('a CDN in words', () => {
    it('goes by its name, else its first host’s domain, else unnamed', () => {
        expect(cdnLabel({name: 'edge-a', hosts: [{host: 'q0.edge.example.net'}]})).toBe('edge-a')
        expect(cdnLabel({hosts: ['q0.edge.example.net']})).toBe('example.net')
        expect(cdnLabel({hosts: []})).toBe('unnamed CDN')
    })

    it('says its state, red under its line, why in the tip', () => {
        expect(stateOf({state: 'through', through: 0.92, line: 80})).toEqual({tone: 'ok', word: 'through 92 %'})
        expect(stateOf({state: 'below', through: 0.614, line: 80})).toEqual({
            tone: 'bad',
            word: 'through 61.4 %',
            tip: 'under its line, 80 %',
        })
        expect(stateOf({state: 'unchecked', why: 'no canary watches r1'})).toMatchObject({
            word: 'not checked',
            tip: 'no canary watches r1',
        })
        expect(stateOf({state: 'trial'}).tone).toBe('info')
    })

    it('counts the failing and the planned', () => {
        expect(countParts([cdn({}), cdn({state: 'off'}), cdn({state: 'planned'})])).toEqual([
            '3 CDNs',
            '1 failing',
            '1 planned',
        ])
        expect(countParts([cdn({})])).toEqual(['1 CDN'])
    })

    it('reads its last reading: every canary through, or the first that failed', () => {
        const now = 10_000
        expect(lastReading([], now)).toBeNull()
        expect(
            lastReading(
                [
                    {canary: 'c1', group: 'a', host: 'h', through: true, at: now - 720},
                    {canary: 'c2', group: 'a', host: 'h', through: true, at: now - 60},
                ],
                now,
            ),
        ).toEqual({text: '2 of 2 canaries · 1 min ago', bad: false})
        expect(
            lastReading([{canary: 'c2', group: 'a', host: 'h', through: false, why: 'stalled', at: now}], now),
        ).toEqual({text: 'download stalled at c2', bad: true})
    })
})

describe('its history', () => {
    it('joins its hosts’ readings per step, weighted by count', () => {
        const p = (at: number, n: number, mean: number) => ({at, n, mean, p50: mean, p90: mean, max: mean})
        const h: History = {
            start: 0,
            end: 3 * 3600,
            step: 3600,
            series: {'cdn/a.example.net': [p(0, 3, 1), p(7200, 1, 0)], 'cdn/b.example.net': [p(0, 1, 0)]},
        }
        expect(throughSteps(h)).toEqual([75, null, 0])
        expect(throughSteps(h, ['cdn/b.example.net'])).toEqual([0, null, null])
    })
})

describe('what it may be in front of', () => {
    const machines = [
        {name: 'r1', relay: {facts: true, entries: ['reality', 'xhttp']}},
        {name: 'r2', relay: {facts: true, entries: ['reality']}},
        {name: 'r3', relay: {facts: false}},
        {name: 's1', server: {}},
        {name: 'c1', kind: 'canary'},
    ] as unknown as Machine[]

    it('a site: relays and servers; a door: relays alone; one not read yet or on a borrowed site says why', () => {
        expect(origins(machines, 'site')).toEqual([
            {name: 'r1', kind: 'relay', why: undefined},
            {name: 'r2', kind: 'relay', why: 'on a borrowed site: needs a domain and 0.29'},
            {name: 'r3', kind: 'relay', why: 'no facts yet'},
            {name: 's1', kind: 'server'},
        ])
        expect(origins(machines, 'door').map((o) => o.name)).toEqual(['r1', 'r2', 'r3'])
    })
})

describe('setting it up', () => {
    it('ticks each step from what the manager sees, never by hand', () => {
        const done = (c: Cdn) => setupSteps(c).map((s) => s.done)
        const host = {host: 'q0.edge.example.net', state: 'planned' as const}
        expect(done(cdn({live: false, changed: true, hosts: [host], state: 'planned'}))).toEqual([
            true,
            false,
            false,
            false,
        ])
        expect(done(cdn({hosts: [{...host, state: 'trial'}], state: 'trial'}))).toEqual([true, true, true, false])
        expect(
            done(
                cdn({
                    hosts: [{...host, state: 'through'}],
                    seen: [{canary: 'c1', group: 'a', host: host.host, through: true}],
                }),
            ),
        ).toEqual([true, true, true, true])
    })

    it('takes hosts as typed: a path only where typed or dropped, an extra only as an object', () => {
        const row = (host: string, more: object = {}) => ({key: 0, host, path: '', extra: '', open: false, ...more})
        expect(hostsOk([row('q0.edge.example.net'), row('')])).toBe(true)
        expect(hostsOk([row('a.example.net'), row('A.example.net')])).toBe(false)
        expect(hostsOk([row('not a host')])).toBe(false)
        expect(hostsOk([row('a.example.net', {extra: '[1]'})])).toBe(false)
        expect(
            hostsBody(
                [
                    row(' gw.example.org ', {path: 'e/k3y/s'}),
                    row('kept.example.org', {had: true}),
                    row('drop.example.org', {had: true, drop: true}),
                    row('x.example.org', {extra: '{"a": 1}'}),
                ],
                true,
            ),
        ).toEqual([
            {host: 'gw.example.org', extra: null, path: 'e/k3y/s'},
            {host: 'kept.example.org', extra: null},
            {host: 'drop.example.org', extra: null, path: null},
            {host: 'x.example.org', extra: {a: 1}},
        ])
        expect(hostsBody([row('a.example.net', {path: 'p'})], false)).toEqual([{host: 'a.example.net', extra: null}])
        expect(parseExtra('  ')).toBeNull()
    })
})

describe('edge addresses', () => {
    it('reads one per line or comma, any alone, and none as the relay’s own', () => {
        expect(parseEdges(' 198.51.100.0/24\n2001:db8::/32, 192.0.2.1 ')).toEqual({
            edges: ['198.51.100.0/24', '2001:db8::/32', '192.0.2.1'],
            bad: undefined,
        })
        expect(parseEdges('ANY')).toEqual({edges: 'any'})
        expect(parseEdges(' \n ')).toEqual({edges: null})
        expect(parseEdges('192.0.2.1\nedge.example.net').bad).toBe('edge.example.net')
        expect(parseEdges('192.0.2.0/024').bad).toBe('192.0.2.0/024')
        expect(edgesText('any')).toBe('any')
        expect(edgesText(['192.0.2.1', '198.51.100.0/24'])).toBe('192.0.2.1\n198.51.100.0/24')
        expect(edgesText(null)).toBe('')
    })
})
