import {describe, expect, it} from 'vitest'

import {strength} from './passphrase'

describe('strength', () => {
    it('follows the service floor, then counts words', () => {
        expect(strength('eleven char')).toBe(0)
        expect(strength('aaaaaaaaaaaaaaaaaaaaaaaa')).toBe(1)
        expect(strength('Tr0ub4dor&3x')).toBe(1)
        expect(strength('orbit candle maple')).toBe(2)
        expect(strength('orbit candle maple tunnel')).toBe(3)
        expect(strength('orbit-candle-maple-tunnel')).toBe(3)
    })
})
