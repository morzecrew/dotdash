import {describe, expect, it} from 'vitest'

import type {Machine} from './api'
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
