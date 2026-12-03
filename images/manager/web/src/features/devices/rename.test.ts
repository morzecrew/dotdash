import {describe, expect, it} from 'vitest'

import type {Device} from './api'
import {checkName} from './rename'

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
