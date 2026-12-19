import {describe, expect, it} from 'vitest'

import type {Rollout} from '@/features/apply/api'
import type {Machine} from '@/features/machines/api'

import type {NetworkView} from './api'
import {behindOf, firstOf, footOf, lineMeta, nextOf, wayOf, type Next} from './updates'

// The model board's network: dotdash 0.33.0 out, servers a1, a2 and b1 (its own release) and relays r1, r2 on 0.32.1,
// canary c1 too; dotdash-utils 0.5.0 out, acme-dns ns on it, vaultwarden on a1 and uptime-kuma on r1 on 0.4.0, the
// latter's 0.5.0 needing you.
const machine = (name: string, kind: string, release: string, more: Partial<Machine> = {}): Machine => ({
    name,
    kind,
    settings: {kind, release: null} as Machine['settings'],
    own_credentials: false,
    groups: kind === 'server' ? ['a'] : [],
    live: true,
    joined: true,
    health: '3/3 up',
    down: false,
    document: 'applied 4',
    document_state: 'ok',
    release,
    morzer: '0.23.0',
    sync: {enabled: true} as Machine['sync'],
    ...more,
})
const app = (product: string, host: string) =>
    machine(`${host}-${product}`, 'app', '0.4.0', {
        product,
        host,
        settings: {kind: 'app', product, host, release: null} as Machine['settings'],
    })
const FLEET = [
    machine('a1', 'server', '0.32.1'),
    machine('a2', 'server', '0.32.1'),
    machine('b1', 'server', '0.32.1', {groups: ['b'], settings: {kind: 'server', release: 'hold'}}),
    machine('r1', 'relay', '0.32.1'),
    machine('r2', 'relay', '0.32.1'),
    machine('c1', 'canary', '0.32.1'),
    machine('ns', 'utility', '0.5.0'),
    app('vaultwarden', 'a1'),
    app('uptime-kuma', 'r1'),
]
const newest = (version: string, unattended = true) => ({
    channel: 'c',
    state: 'ok' as const,
    newest: {version, released_at: 1796688000, rollback_safe: unattended, unattended},
})
const NETWORK = {
    hold_updates: false,
    auto_apply: true,
    through: ['server'],
    once: [],
    server_release: '0.32.1',
    canary_release: 'hold',
    channels: {
        server: newest('0.33.0'),
        relay: newest('0.33.0'),
        canary: newest('0.33.0'),
        utility: newest('0.5.0'),
        vaultwarden: newest('0.5.0'),
        'uptime-kuma': newest('0.5.0', false),
    },
} as unknown as NetworkView
// 01:00 UTC: tonight's hours still to come, in their order.
const NOW = Date.UTC(2026, 11, 8, 1) / 1000

const next = (network: Partial<NetworkView> = {}, machines = FLEET, rollout: Rollout | null = null, compact = false) =>
    nextOf({...NETWORK, ...network}, machines, rollout, {compact, now: NOW})
/** Each row as the card says it: "04:00 UTC · Relays: r1, r2 install 0.33.0". */
const said = (n: Next) => n.rows.map((r) => `${r.at ? `${r.at} UTC · ` : ''}${r.title}: ${r.meta}`)
const on = (release: string, ...names: string[]) => FLEET.map((m) => (names.includes(m.name) ? {...m, release} : m))

describe('Next, every case of the model board', () => {
    it('says, in time order, what each line does tonight and what waits for you, and the quiet lines in its foot', () => {
        const n = next()
        expect(said(n)).toEqual([
            '02:00 UTC · Servers: The manager sends 0.33.0 to a1, a2 in 2 waves',
            '04:00 UTC · Relays: r1, r2 install 0.33.0',
            '06:30 UTC · Cover apps: vaultwarden on a1 installs 0.5.0',
            'Needs you · uptime-kuma on r1: 0.5.0 can’t be rolled back, so it installs by ticket',
        ])
        expect(n.rows.at(-1)?.ticket).toMatchObject({machine: {name: 'r1-uptime-kuma'}, version: '0.5.0'})
        expect(footOf(n)).toBe('Canaries stay on 0.32.1 · Acme is up to date')
        // The Overview's words: shorter, and its first three rows.
        const short = next({}, FLEET, null, true)
        expect(said(short)[0]).toBe('02:00 UTC · Servers: The manager sends 0.33.0, 2 waves')
        expect(said(short).at(-1)).toBe('Needs you · uptime-kuma: 0.5.0 installs by ticket')
        const first = firstOf(short, false)
        expect(first.shown.map((r) => r.title)).toEqual(['Servers', 'Relays', 'Needs you · uptime-kuma'])
        expect(first.foot).toBe('And 1 more tonight · canaries stay · Acme up to date')
    })

    it('a release Not now set aside: last, with Draft it, and neither sent nor drafted; a newer one goes as before', () => {
        const n = next({set_aside: {server: '0.33.0'}})
        expect(said(n)).toEqual([
            '04:00 UTC · Relays: r1, r2 install 0.33.0',
            '06:30 UTC · Cover apps: vaultwarden on a1 installs 0.5.0',
            'Needs you · uptime-kuma on r1: 0.5.0 can’t be rolled back, so it installs by ticket',
            'Servers: 0.33.0 set aside',
        ])
        expect(n.rows.at(-1)?.aside).toBe('0.33.0')
        // Named again since (Update now): no longer set aside, as the draft says.
        expect(next({set_aside: {server: '0.33.0'}, server_release: '0.33.0'}).rows.some((r) => r.aside)).toBe(false)
        expect(said(next({set_aside: {server: '0.32.9'}}))[0]).toBe(
            '02:00 UTC · Servers: The manager sends 0.33.0 to a1, a2 in 2 waves',
        )
    })

    it('orders the hours by when each comes next', () => {
        expect(next({}, FLEET, null).rows[0]?.at).toBe('02:00')
        const late = nextOf(NETWORK, FLEET, null, {now: NOW + 4 * 3600})
        expect(late.rows.map((r) => r.at)).toEqual(['06:30', '02:00', '04:00', undefined])
    })

    it('every machine on the newest: up to date, said once', () => {
        const current = {through: [], server_release: null, canary_release: null}
        const fleet = on('0.33.0', 'a1', 'a2', 'r1', 'r2', 'c1')
        const n = next(current, fleet)
        expect(n.quiet).toEqual([{current: true, text: 'Servers, relays, canaries and Acme are up to date'}])
        expect(next(current, fleet, null, true).quiet[0]?.text).toBe('servers, relays, canaries and Acme up to date')
        expect(said(n)).toEqual([
            '06:30 UTC · Cover apps: vaultwarden on a1 installs 0.5.0',
            'Needs you · uptime-kuma on r1: 0.5.0 can’t be rolled back, so it installs by ticket',
        ])
        expect(behindOf({...NETWORK, ...current}, fleet)).toEqual(['0.5.0'])
        // dotdash-utils' lines in their order, the cover apps before Acme.
        const apps = fleet.map((m) => (m.kind === 'app' ? {...m, release: '0.5.0'} : m))
        expect(next(current, apps).quiet[0]?.text).toBe('Servers, relays, canaries, cover apps and Acme are up to date')
        // No row: the card's Up to date says it, and the foot only who stays.
        const done = next(
            current,
            fleet.filter((m) => m.kind !== 'app'),
        )
        expect([done.rows, footOf(done)]).toEqual([[], ''])
        expect(
            footOf(
                next(
                    {through: [], server_release: null},
                    fleet.filter((m) => m.kind !== 'app'),
                ),
            ),
        ).toBe('Canaries stay on 0.33.0')
    })

    it('Nightly that needs you: a ticket on each machine, as its timer only stages it', () => {
        const n = next({channels: {...NETWORK.channels, relay: newest('0.33.0', false)}})
        expect(said(n).filter((s) => s.includes('r1') || s.includes('r2'))).toEqual([
            'Needs you · r1: 0.33.0 can’t be rolled back, so it installs by ticket',
            'Needs you · r2: 0.33.0 can’t be rolled back, so it installs by ticket',
            'Needs you · uptime-kuma on r1: 0.5.0 can’t be rolled back, so it installs by ticket',
        ])
    })

    it('Nightly with a release moving its data past what a machine’s reads: a ticket there alone, saying why', () => {
        const kuma = {...newest('0.5.0'), newest: {...newest('0.5.0').newest, database_schema_produces: 2}}
        const fleet = FLEET.map((m) => (m.product === 'uptime-kuma' ? {...m, schema_max: 1} : m))
        const n = next({channels: {...NETWORK.channels, 'uptime-kuma': kuma}}, fleet)
        expect(said(n).slice(-2)).toEqual([
            '06:30 UTC · Cover apps: vaultwarden on a1 installs 0.5.0',
            'Needs you · uptime-kuma on r1: 0.5.0 moves its data to a newer generation: run its update yourself.',
        ])
    })

    it('through the manager: sent at the hour, in the draft without auto-apply, Publish first when it needs you', () => {
        expect(said(next({auto_apply: false}))).toContain('Servers: 0.33.0 is in your draft · Publish sends it')
        expect(said(next({server_release: '0.33.0'}))[0]).toBe('Servers: Installing 0.33.0')
        const asks = next({channels: {...NETWORK.channels, server: newest('0.33.0', false)}})
        expect(said(asks).slice(-3, -1)).toEqual([
            'Needs you · a1: 0.33.0 can’t be rolled back: Publish, then its ticket',
            'Needs you · a2: 0.33.0 can’t be rolled back: Publish, then its ticket',
        ])
    })

    it('stay: nothing moves, said in the foot', () => {
        const n = next()
        expect(n.quiet[0]).toEqual({current: false, text: 'Canaries stay on 0.32.1'})
        expect(behindOf(NETWORK, FLEET)).toEqual(['0.33.0', '0.5.0'])
        expect(behindOf({...NETWORK, through: [], server_release: 'hold', relay_release: 'hold'}, FLEET)).toEqual([
            '0.5.0',
        ])
    })

    it('Update now’s newest on a Nightly line reads Nightly, installing, then up to date; an older one stays', () => {
        const once = {relay_release: '0.33.0', once: ['relay' as const]}
        expect(wayOf({...NETWORK, ...once}, 'relay')).toEqual({way: 'nightly', named: '0.33.0', once: true})
        expect(said(next(once))[0]).toBe('Relays: Installing 0.33.0')
        expect(said(next({...once, auto_apply: false}))[0]).toBe(
            'Relays: Installing 0.33.0, then back to Nightly at the next Publish',
        )
        expect(footOf(next(once, on('0.33.0', 'r1', 'r2')))).toContain('Relays and Acme are up to date')
        expect(lineMeta({...NETWORK, ...once}, FLEET, 'relay')).toBe('Nightly · 2 on 0.32.1')

        const pin = {relay_release: '0.32.0'}
        expect(wayOf({...NETWORK, ...pin}, 'relay').way).toBe('pin')
        expect(said(next(pin))[0]).toBe('Relays: Installing 0.32.0, then stay')
        expect(next(pin, on('0.32.0', 'r1', 'r2')).quiet.map((q) => q.text)).toContain('Relays stay on 0.32.0')
        expect(lineMeta({...NETWORK, ...pin}, FLEET, 'relay')).toBe('0.32.0, then stay · 2 on 0.32.1')
    })

    it('going out in waves: the line’s own waves, who is on it and what the rest wait for', () => {
        const rollout = {waves: [['a1'], ['a2']], wave: 0, to: {a1: '0.33.0', a2: '0.33.0'}} as unknown as Rollout
        const n = next({server_release: '0.33.0'}, on('0.33.0', 'a1'), rollout)
        expect(said(n)[0]).toBe('Servers: Waves 1–2 of 2 · a1 on 0.33.0, a2 after wave 1')
        expect(n.rows[0]?.wave).toBe(true)
        expect(firstOf(n, true).shown.map((r) => r.title)).not.toContain('Servers')
    })

    it('one rollout over every kind: each line its own wave, never the rollout’s on each', () => {
        const to = {a1: '0.33.0', a2: '0.33.0', r1: '0.33.0', r2: '0.33.0', c1: '0.33.0'}
        const rollout = {waves: [['a1', 'a2'], ['r1', 'r2'], ['c1']], wave: 0, to} as unknown as Rollout
        const lines = {server_release: '0.33.0', relay_release: '0.33.0', canary_release: '0.33.0'}
        expect(said(next(lines, on('0.33.0', 'a1'), rollout))).toEqual(
            expect.arrayContaining([
                'Servers: Wave 1 of 3 · a1, a2 on 0.33.0',
                'Relays: Wave 2 of 3 · r1, r2 after wave 1',
                'Canaries: Wave 3 of 3 · c1 after wave 2',
            ]),
        )
        const paused = {...rollout, wave: 1, paused: true} as unknown as Rollout
        expect(said(next(lines, on('0.33.0', 'a1', 'a2'), paused))).toEqual(
            expect.arrayContaining([
                'Relays: Wave 2 of 3 · r1, r2 on 0.33.0',
                'Canaries: Wave 3 of 3, paused · c1 after wave 2',
            ]),
        )
    })

    it('a machine with its own release: left out of its line, said in the line’s row', () => {
        expect(said(next())[0]).not.toContain('b1')
        expect(lineMeta(NETWORK, FLEET, 'server')).toBe('Through the manager · 2 on 0.32.1 · b1 keeps its own')
        expect(lineMeta(NETWORK, FLEET, 'canary')).toBe('Stay · 1 on 0.32.1')
        expect(lineMeta(NETWORK, FLEET, 'app')).toBe('Nightly · 2 on 0.4.0')
    })

    it('a machine whose document can’t take a named release says why, with its ticket', () => {
        const n = next(
            {server_release: '0.33.0'},
            FLEET.map((m) => (m.name === 'a2' ? {...m, morzer: '0.20.0'} : m)),
        )
        expect(said(n)).toContain(
            'Needs you · a2: Its morzer 0.20.0 takes no release from the manager: 0.21 and later do.',
        )
        // On Nightly its own timer installs it: no ticket.
        expect(
            said(
                next(
                    {},
                    FLEET.map((m) => (m.name === 'r2' ? {...m, morzer: '0.20.0'} : m)),
                ),
            ),
        ).toContain('04:00 UTC · Relays: r1, r2 install 0.33.0')
    })

    it('hold every update: one row, Held, with what is out', () => {
        const n = next({hold_updates: true})
        expect(n).toMatchObject({held: true, rows: [], quiet: [], behind: ['0.33.0', '0.5.0']})
        expect(footOf(n)).toBe('')
    })
})
