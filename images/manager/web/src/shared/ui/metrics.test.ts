import {describe, expect, it} from 'vitest'

import {formatDelta} from './MetricCard'
import {sparkBars, sparkPaths} from './Sparkline'

describe('sparkPaths', () => {
    it('scales from the lowest value at y 28 to the highest at 4, the area down to the baseline', () => {
        const {line, area, dots} = sparkPaths([10, 20, 30])
        expect(line).toBe('M0 28 L50 16 L100 4')
        expect(area).toBe('M0 32 L0 28 L50 16 L100 4 L100 32 Z')
        expect(dots).toEqual([])
    })

    it('breaks the line at a gap and makes a lone point a dot', () => {
        const {line, area, dots} = sparkPaths([1, 2, null, 5, null, 3, 4])
        expect(line.match(/M/g)).toHaveLength(2)
        expect(area.match(/Z/g)).toHaveLength(2)
        expect(dots).toEqual([[50, 4]])
    })

    it('puts a flat series in the middle', () => {
        expect(sparkPaths([7, 7]).line).toBe('M0 16 L100 16')
    })

    it('marks a threshold only where the series crosses it', () => {
        expect(sparkPaths([100, 500], 300).mark).toBe(16)
        expect(sparkPaths([30, 40], 300).mark).toBeNull()
    })
})

describe('formatDelta', () => {
    it('signs a change with a real minus', () => {
        expect(formatDelta(4, 'ms')).toBe('+4 ms')
        expect(formatDelta(-3.04, 'ms')).toBe('−3 ms')
        expect(formatDelta(0.02, '%')).toBe('±0 %')
        expect(formatDelta(1.5)).toBe('+1.5')
    })
})

describe('sparkBars', () => {
    it('stands each bar in the middle of its slot, from zero up to the highest, skipping zeros and gaps', () => {
        const bars = sparkBars([10, null, 0, 20])
        expect(bars).toEqual([
            {x: 3.75, y: 18, width: 17.5, height: 14},
            {x: 78.75, y: 4, width: 17.5, height: 28},
        ])
    })
})
