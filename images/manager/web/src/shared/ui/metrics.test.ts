import {describe, expect, it} from 'vitest'

import {formatDelta} from './MetricCard'
import {sparkPaths} from './Sparkline'

describe('sparkPaths', () => {
    it('scales from the lowest value at the bottom to the highest at the top', () => {
        const {line, dots} = sparkPaths([10, 20, 30], 20)
        expect(line).toBe('M0 18.5 L50 10 L100 1.5')
        expect(dots).toEqual([])
    })

    it('breaks the line at a gap and makes a lone point a dot', () => {
        const {line, area, dots} = sparkPaths([1, 2, null, 5, null, 3, 4], 10)
        expect(line.match(/M/g)).toHaveLength(2)
        expect(area.match(/Z/g)).toHaveLength(2)
        expect(dots).toEqual([[50, 1.5]])
    })

    it('puts a flat series in the middle', () => {
        expect(sparkPaths([7, 7], 20).line).toBe('M0 10 L100 10')
    })
})

describe('formatDelta', () => {
    it('signs a change with a real minus and says whether it went the good way', () => {
        expect(formatDelta(4, 'ms')).toEqual({text: '+4 ms', tone: 'warn'})
        expect(formatDelta(-3.04, 'ms')).toEqual({text: '−3 ms', tone: 'ok'})
        expect(formatDelta(0.02, '%', true)).toEqual({text: '±0 %', tone: 'idle'})
        expect(formatDelta(1.5, '%', true)).toEqual({text: '+1.5 %', tone: 'ok'})
    })
})
