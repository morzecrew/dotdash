import {describe, expect, it} from 'vitest'

import type {Machine} from './api'
import {likeSettings, nextName} from './MachineForm'
import {sorted} from './MachinesPage'

const machine = (name: string, more: Partial<Machine> = {}): Machine => ({
    name,
    kind: 'server',
    settings: {kind: 'server'},
    own_credentials: false,
    groups: ['a'],
    live: true,
    joined: true,
    health: '',
    down: false,
    document: '',
    document_state: 'ok',
    ...more,
})

describe('Through · 24 h', () => {
    it('sorts by the share, a "—" last either way', () => {
        const rows = [machine('a1', {through: 0.9}), machine('home'), machine('r1', {through: 0.5})].map((m) => ({
            machine: m,
            offer: null,
        }))
        const col = {
            id: 'through',
            label: '',
            cell: () => null,
            sort: (r: {machine: Machine}) => r.machine.through ?? null,
        }
        const names = (desc: boolean) => sorted(rows, [col], {id: 'through', desc}).map((r) => r.machine.name)
        expect(names(false)).toEqual(['r1', 'a1', 'home'])
        expect(names(true)).toEqual(['a1', 'r1', 'home'])
    })
})

describe('Add a server or relay like it', () => {
    it('takes the next free name', () => {
        expect(nextName('a1', ['a1'])).toBe('a2')
        expect(nextName('edge', ['edge'])).toBe('edge-2')
        expect(nextName('r1', ['r1', 'r2', 'r3'])).toBe('r4')
        expect(nextName('edge-2', [])).toBe('edge-3')
    })

    it('copies a server’s group and release, never its provider or address date', () => {
        const a1 = machine('a1', {
            settings: {kind: 'server', release: 'hold', provider: 'p', address_since: '2026-11-01'},
        })
        expect(likeSettings(a1)).toEqual({kind: 'server', group: 'a', release: 'hold'})
    })

    it('copies a relay’s groups, links, spare, standby and release, never its paths off, cdn_only or via', () => {
        const r1 = machine('r1', {
            kind: 'relay',
            settings: {
                kind: 'relay',
                groups: ['a'],
                tunnel_group: ['a'],
                server_link: 'reality',
                spare: true,
                standby: ['a'],
                release: '0.27.0',
                cdn_only: true,
                off: ['reality'],
                via: ['r2'],
                provider: 'p',
            },
        })
        expect(likeSettings(r1)).toEqual({
            kind: 'relay',
            groups: ['a'],
            tunnel_group: ['a'],
            server_link: 'reality',
            spare: true,
            standby: ['a'],
            release: '0.27.0',
        })
    })
})
