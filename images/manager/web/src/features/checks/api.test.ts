import {describe, expect, it} from 'vitest'

import {sortChecks, toLookAt, type Check} from './api'

const check = (key: string, state: Check['state'], dismissed = false): Check => ({
    key,
    area: 'manager',
    state,
    title: key,
    said: '',
    dismissed: dismissed ? {until: 'change', at: 0} : null,
})

describe('sortChecks', () => {
    it('puts issues worst first, keeps those set aside apart, and counts the rest as passing', () => {
        const got = sortChecks([
            check('u', 'unknown'),
            check('p', 'pass'),
            check('w', 'warning'),
            check('f', 'fail'),
            check('w2', 'warning', true),
            check('n', 'na'),
        ])
        expect(got.issues.map((c) => c.key)).toEqual(['f', 'w', 'u'])
        expect(got.dismissed.map((c) => c.key)).toEqual(['w2'])
        expect(got.passing.map((c) => c.key)).toEqual(['p', 'n'])
    })
})

describe('toLookAt', () => {
    it('counts failing and warnings no one set aside, never unknowns', () => {
        expect(
            toLookAt([check('f', 'fail'), check('w', 'warning'), check('w2', 'warning', true), check('u', 'unknown')]),
        ).toBe(2)
    })
})
