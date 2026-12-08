import {describe, expect, it} from 'vitest'

import type {Group} from './api'
import {ownDirect, routeLine} from './GroupsTab'

const group = (over: Partial<Group>): Group => ({name: 'a', devices: [], servers: [], relays: [], live: true, ...over})

describe('routeLine', () => {
    it('reads relays then servers, says when it has no relay, and when no server carries it', () => {
        expect(routeLine(group({relays: ['r1'], servers: ['a1', 'a2']}))).toBe('r1 → a1, a2')
        expect(routeLine(group({relays: ['r1', 'r2'], servers: ['b1']}))).toBe('r1, r2 → b1')
        expect(routeLine(group({servers: ['c1']}))).toBe('no relay → c1')
        expect(routeLine(group({relays: ['r1']}))).toBe('no server carries it yet')
    })
})

describe('ownDirect', () => {
    it('is its own direct links only where they differ from the network’s', () => {
        expect(ownDirect(group({servers: ['b1'], direct: true}), false)).toBe(true)
        expect(ownDirect(group({servers: ['b1'], direct: false}), true)).toBe(false)
        expect(ownDirect(group({servers: ['b1'], direct: true}), true)).toBeUndefined()
        expect(ownDirect(group({servers: ['b1'], direct: null}), false)).toBeUndefined()
        expect(ownDirect(group({servers: ['b1']}), true)).toBeUndefined()
    })

    it('is nothing for a group no server carries', () => {
        expect(ownDirect(group({direct: false}), true)).toBeUndefined()
    })
})
