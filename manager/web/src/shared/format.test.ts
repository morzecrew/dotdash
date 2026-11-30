import {describe, expect, it} from 'vitest'

import {ago} from './format'

describe('ago', () => {
    const now = 1_800_000_000
    it('names the largest unit under its next', () => {
        expect(ago(now - 30, now)).toBe('30 seconds ago')
        expect(ago(now - 180, now)).toBe('3 minutes ago')
        expect(ago(now - 7200, now)).toBe('2 hours ago')
        expect(ago(now + 29 * 86400, now)).toBe('in 29 days')
        expect(ago(now, now)).toBe('now')
        expect(ago(now - 180, now, true)).toBe('3m ago')
    })
})
