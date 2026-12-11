import {describe, expect, it} from 'vitest'

import type {Machine, Reading, Settings} from './api'
import {legTitle} from './History'
import {changedParts} from './MachineForm'
import {sentence} from './MachinePage'
import {cell, pathsOf, readingsOf} from './Overview'

const base: Machine = {
    name: 'a1',
    kind: 'server',
    settings: {kind: 'server'},
    own_credentials: false,
    groups: ['a'],
    live: true,
    joined: true,
    health: '5/5 up',
    down: false,
    document: 'applied 4',
    document_state: 'ok',
}
const reading: Reading = {
    paths: {xhttp: true, reality: false, hysteria2: true, mkcp: true},
    latency_ms: {xhttp: 80, hysteria2: 60},
    stalled: {hysteria2: 16_384},
    stalled_up: ['mkcp'],
}
const canary = (name: string, readings: Record<string, Reading>): Machine => ({
    ...base,
    name,
    kind: 'canary',
    settings: {kind: 'canary', watches: []},
    readings,
})
const relay = {name: 'r1', facts: true, via: [], via_link: 'reality', spare: false, standby: false, burnt: false}

describe('readings', () => {
    it('takes each canary’s readings of a machine, in each group, and no other machine’s', () => {
        const all = [
            base,
            canary('c1', {'a1@a': reading, 'a10@a': reading}),
            canary('c2', {'a1@b': reading, 'r1@a': reading}),
        ]
        expect(readingsOf(base, all).map((r) => [r.canary, r.target])).toEqual([
            ['c1', 'a1@a'],
            ['c2', 'a1@b'],
        ])
    })

    it('reads each path as through with its time, blocked, frozen, or not read', () => {
        expect(cell(reading, 'xhttp')).toEqual({state: 'through', ms: 80})
        expect(cell(reading, 'reality')).toEqual({state: 'blocked'})
        expect(cell(reading, 'hysteria2')).toEqual({state: 'frozen', ms: 60, note: 'frozen after 16 KB'})
        expect(cell(reading, 'mkcp')).toEqual({state: 'frozen', ms: undefined, note: 'frozen on upload'})
        expect(cell(reading, 'cdn')).toEqual({state: 'none'})
    })

    it('lists every path read, in the order devices try them', () => {
        expect(pathsOf([reading, {paths: {'xhttp-reality': true}}])).toEqual([
            'reality',
            'xhttp',
            'xhttp-reality',
            'mkcp',
            'hysteria2',
        ])
    })
})

describe('changedParts', () => {
    it('marks the tabs whose settings differ, and the credential tab once one is typed', () => {
        const before: Settings = {kind: 'relay', groups: ['a'], via: [], release: null}
        expect([...changedParts(before, null, '')]).toEqual([])
        expect([...changedParts(before, {...before, groups: ['a']}, '')]).toEqual([])
        expect([...changedParts(before, {...before, via: ['r2'], release: 'hold'}, 'doc')].sort()).toEqual([
            'credential',
            'links',
            'release',
        ])
        expect([...changedParts(before, {...before, spare: true}, '')]).toEqual(['general'])
    })
})

describe('sentence', () => {
    it('says what a machine does, from its facts', () => {
        const server = {
            ...base,
            server: {name: 'a1', group: 'a', facts: true, burnt: false, serves: ['reality', 'xhttp']},
            traffic: {devices: 1, at: 0},
        }
        const all = [
            server,
            {...base, name: 'r1', kind: 'relay', relay: {...relay, links: [{group: 'a', state: 'live'}]}},
        ]
        expect(sentence(server, all)).toBe('Serves a through r1 for 1 device')
        expect(sentence({...server, joined: false}, all)).toBe('Not joined yet: Install makes its command')
        const r = all[1] as Machine
        expect(sentence(r, all)).toBe('Carries a')
        expect(sentence(canary('c1', {}), all)).toBe('No reading yet')
        const ns = {...r, kind: 'utility', relay: null, document: 'applied 1797024802980'}
        expect(sentence(ns, all)).toBe('')
        const acme_dns = {zone: 'acme.example.org', nameserver: 'ns.example.org', address: '', api: '', token: true}
        expect(sentence({...ns, acme_dns}, all)).toBe('Answers ACME challenges under acme.example.org')
        expect(sentence(canary('c1', {'a1@a': reading, 'r1@a': reading, 'r1@b': reading}), all)).toBe(
            'Reads 3 targets on 2 machines',
        )
    })
})

describe('legTitle', () => {
    const a1 = {...base, server: {domain: 'a1.example.net'}} as Machine
    it('names a leg by its group alone, the host on hover; several in a group by server, else host', () => {
        expect(legTitle('a/x.example.net', [a1], ['a/x.example.net', 'b/y.example.net'])).toEqual({
            title: 'a',
            hint: 'x.example.net',
        })
        const two = ['a/a1.example.net', 'a/x.example.net']
        expect(legTitle('a/a1.example.net', [a1], two).title).toBe('a · a1')
        expect(legTitle('a/x.example.net', [a1], two).title).toBe('a · x.example.net')
    })
})
