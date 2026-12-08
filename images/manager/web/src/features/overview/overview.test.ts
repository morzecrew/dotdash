import {describe, expect, it} from 'vitest'

import type {Deployment} from '@/features/apply/api'
import type {Check} from '@/features/checks/api'
import type {Group} from '@/features/devices/api'
import type {Machine} from '@/features/machines/api'

import {slowOf} from '@/shared/slow'

import {
    attention,
    byRelease,
    fleet,
    held,
    indirect,
    lastPublish,
    newestOf,
    outRelease,
    overSlow,
    ownRelease,
    percent,
    pickedUp,
    releases,
    shades,
    staged,
} from './overview'

const server: Machine = {
    name: 'a1',
    kind: 'server',
    settings: {kind: 'server'},
    own_credentials: false,
    groups: ['a'],
    live: true,
    joined: true,
    health: '5/5 up, row 3m',
    down: false,
    document: 'applied 4',
    document_state: 'ok',
    cert_days: 60,
    release: '0.25.0',
    paths: {reality: 'ok', xhttp: 'ok'},
}
const relay: Machine = {...server, name: 'r1', kind: 'relay', settings: {kind: 'relay'}, paths: {reality: 'off'}}
const check = (key: string, state: Check['state']): Check => ({
    key,
    area: 'machines',
    state,
    title: key,
    said: `${key} said`,
})

describe('fleet', () => {
    it('counts the tiles from machines and checks', () => {
        const machines = [
            server,
            {...server, name: 'a2', down: true},
            {...relay, burnt: true},
            {...relay, name: 'r2', joined: false},
        ]
        const n = fleet(machines, [check('x', 'fail'), check('y', 'warning'), check('z', 'pass')])
        expect(n).toMatchObject({machines: 4, joined: 3, healthy: 1, bad: 2, relays: 2, relaysLive: 0})
        expect(n).toMatchObject({relaysBurnt: 1, paths: 6, through: 4, failing: 1, warnings: 1})
    })

    it('leaves out the paths of servers no device reaches itself', () => {
        const groups = [
            {name: 'a', servers: ['a1'], direct: false},
            {name: 'b', servers: ['b1'], direct: null},
        ] as unknown as Group[]
        expect([...indirect(groups, true)]).toEqual(['a1'])
        expect([...indirect(groups, false)]).toEqual(['a1', 'b1'])
        const all = fleet([server, relay], []).paths
        expect(fleet([server, relay], [], indirect(groups, true)).paths).toBe(
            all - Object.keys(server.paths ?? {}).length,
        )
    })
})

describe('overSlow', () => {
    it('holds each reading to its canary’s own line for the target, else the default', () => {
        const canary = (name: string, readings: Machine['readings']): Machine => ({
            ...server,
            name,
            kind: 'canary',
            settings: {kind: 'canary', watches: ['a1', 'r1']},
            readings,
        })
        const machines = [
            server,
            canary('c1', {'a1@a': {latency_ms: {reality: 250, xhttp: 350}}, 'r1@a': {latency_ms: {reality: 420}}}),
            canary('c2', {'r1@a': {latency_ms: {reality: 420}}}),
        ]
        expect(overSlow(machines, slowOf({slow_ms: 300}))).toBe(3)
        // c1's own line for r1: its 420 ms there is fine, c2's still slow; a1 keeps the default.
        expect(overSlow(machines, slowOf({slow_ms: 300, slow_lines: {c1: {r1: 500}}}))).toBe(2)
        expect(overSlow(machines, slowOf({slow_ms: 200, slow_lines: {c1: {r1: 500}}}))).toBe(3)
    })
})

describe('percent', () => {
    it('rounds, and has nothing to say of nothing', () => {
        expect(percent(2, 3)).toBe(67)
        expect(percent(0, 0)).toBeNull()
    })
})

describe('attention', () => {
    it('lists bad machines, then warnings, with failing checks among the bad', () => {
        const items = attention(
            [
                server,
                {...server, name: 'a2', stale: true, warnings: ['row 20m old']},
                {...relay, down: true, seen: '3m'},
            ],
            [check('x', 'fail'), check('y', 'warning')],
        )
        expect(items.map((i) => [i.key, i.tone, i.detail])).toEqual([
            ['m:r1', 'bad', `Down: ${server.health}`],
            ['c:x', 'bad', 'x said'],
            ['m:a2', 'warn', 'row 20m old'],
        ])
    })
})

describe('releases and staged', () => {
    it('counts machines by what they run, and what waits staged', () => {
        const machines = [server, {...server, name: 'a2', staged: '0.26.0'}, {...relay, release: '0.26.0'}]
        expect(releases(machines)).toEqual([
            ['0.25.0', 2],
            ['0.26.0', 1],
        ])
        expect(staged(machines)).toEqual([['0.26.0', 1]])
        expect(staged([{...server, release: '0.26.0', staged: '0.26.0'}])).toEqual([])
    })

    it('reads a machine’s own release, where its kind has one', () => {
        expect(ownRelease(server)).toBeNull()
        expect(ownRelease({...server, settings: {kind: 'server', release: 'hold'}} as Machine)).toBe('hold')
    })
})

describe('shades', () => {
    it('gives the newest the accent and older releases steps, the nearer the stronger', () => {
        const on = (release: string, kind = 'server') => ({...server, release, kind}) as Machine
        const network = {channels: {server: {newest: {version: '0.27.0'}}, relay: {newest: {version: '0.26.0'}}}}
        const shade = shades(
            ['0.27.0', '0.26.0', '0.25.0', '0.24.0', '0.9.0'].map((v) => on(v)),
            network,
        )
        expect(['0.27.0', '0.26.0', '0.25.0', '0.24.0', '0.9.0'].map(shade)).toEqual([
            'accent',
            'old1',
            'old2',
            'old3',
            'old3',
        ])
        // A row of relays alone: their own channel's newest.
        expect(shades([on('0.26.0', 'relay'), on('0.25.0', 'relay')], network)('0.26.0')).toBe('accent')
        // Before a channel was read, every release is a step.
        expect(shades([on('0.26.0'), on('0.25.0')], {})('0.26.0')).toBe('old1')
    })
})

describe('the cover apps’ line', () => {
    it('counts them apart, by each product’s channel of dotdash-utils’ one release, and holds by app_release', () => {
        const app = (name: string, product: string, release: string) =>
            ({...server, name, kind: 'app', product, host: 'a1', release, settings: {kind: 'app'}}) as Machine
        const vw = app('r1-vaultwarden', 'vaultwarden', '0.4.0')
        const kuma = app('a1-uptime-kuma', 'uptime-kuma', '0.5.0')
        const network = {
            channels: {
                server: {newest: {version: '0.32.0'}},
                vaultwarden: {newest: {version: '0.5.0'}},
                'uptime-kuma': {newest: {version: '0.5.0'}},
            },
        }
        expect(newestOf(network, 'app')).toBe('0.5.0')
        // dotdash's figures leave them out; theirs leave the servers out.
        expect(outRelease(network, [server, vw, kuma])).toEqual({version: '0.32.0', behind: 1})
        expect(outRelease(network, [server, vw, kuma], ['app'])).toEqual({version: '0.5.0', behind: 1})
        expect(byRelease([server, vw, kuma], ['app']).map(([v, ms]) => [v, ms.length])).toEqual([
            ['0.5.0', 1],
            ['0.4.0', 1],
        ])
        expect(byRelease([server, vw])).toEqual([['0.25.0', [server]]])
        expect(held(vw, {app_release: 'hold'})).toBe(true)
        expect(held(server, {app_release: 'hold'})).toBe(false)
    })
})

describe('deployments', () => {
    const d = (cause: Deployment['cause'], states: string[]): Deployment =>
        ({
            at: 1,
            cause,
            revision: 3,
            machines: states.map((state, i) => ({name: `m${i}`, kind: 'server', serial: 1, state})),
        }) as Deployment

    it('finds the last publish past renewals, and counts what was applied of what went out', () => {
        const renewal = d('renewal', [])
        const publish = d('publish', ['applied', 'sent', 'failed'])
        expect(lastPublish([renewal, publish])).toBe(publish)
        expect(pickedUp(publish)).toEqual({applied: 1, of: 2})
    })
})
