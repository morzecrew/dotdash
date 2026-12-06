import {describe, expect, it} from 'vitest'

import type {Device} from './api'
import {checkName, takenIn} from './rename'

const device = (name: string, group: string, state: Device['state'] = 'live'): Device => ({
    id: `${name}@${group}`,
    name,
    group,
    desktop: false,
    pools: [],
    state,
    warnings: [],
})

const phone = device('phone', 'main')
const devices = [phone, device('tablet', 'main'), device('laptop', 'reserve'), device('old', 'main', 'revoked')]

describe('checkName', () => {
    it('takes a name free in its group, whatever other groups hold', () => {
        expect(checkName('laptop', phone, devices, [])).toEqual({ok: true, hint: expect.stringContaining('main')})
    })

    it('refuses its own name, a name taken in its group, and a bad shape', () => {
        expect(checkName('phone', phone, devices, []).ok).toBe(false)
        expect(checkName('tablet', phone, devices, [])).toEqual({ok: false, hint: 'tablet is in main already'})
        expect(checkName('Phone', phone, devices, []).ok).toBe(false)
        expect(checkName('-phone', phone, devices, []).ok).toBe(false)
        expect(checkName('a'.repeat(33), phone, devices, []).ok).toBe(false)
    })

    it('frees a revoked device’s name', () => {
        expect(checkName('old', phone, devices, []).ok).toBe(true)
    })

    it('keeps machines’ names and their prefixes', () => {
        expect(checkName('atlas', phone, devices, ['atlas']).ok).toBe(false)
        expect(checkName('relay-tab', phone, devices, []).ok).toBe(false)
        expect(checkName('canary-x', phone, devices, []).ok).toBe(false)
    })
})

describe('takenIn', () => {
    const ids = (...ds: Device[]) => ds.map((d) => d.id)

    it('names a mover whose name the group holds, but not a revoked one’s', () => {
        expect(takenIn('main', ids(device('laptop', 'reserve')), devices)).toEqual([])
        expect(takenIn('reserve', ids(phone), [...devices, device('phone', 'reserve')])).toEqual(['phone'])
        expect(takenIn('main', ids(device('old', 'reserve')), [...devices, device('old', 'reserve')])).toEqual([])
    })

    it('names every one in a bulk move, and two movers that share a name', () => {
        const spare = [...devices, device('phone', 'spare'), device('tablet', 'spare'), device('laptop', 'spare')]
        const movers = ids(phone, device('tablet', 'main'), device('laptop', 'reserve'))
        expect(takenIn('spare', movers, spare)).toEqual(['phone', 'tablet', 'laptop'])
        const twins = [...devices, device('phone', 'reserve')]
        expect(takenIn('spare', ids(phone, device('phone', 'reserve')), twins)).toEqual(['phone'])
        expect(takenIn('main', ids(phone, device('laptop', 'reserve')), devices)).toEqual([])
    })
})
