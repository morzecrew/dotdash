import {describe, expect, it} from 'vitest'

import {chart, coarser, nearest, niceMax, SLOTS, type History, type Point} from './history'

const STEP = 600
// Midnight UTC, so longer steps start there too.
const START = 1_800_000_000 - (1_800_000_000 % 86_400)
/** A point in step i: n points, mean, and one latency for every statistic. */
const at = (i: number, mean: number, ms = 0): Point => ({
    at: START + i * STEP,
    n: 1,
    mean,
    p50: ms,
    p90: ms * 2,
    max: ms * 3,
})
const history = (series: History['series'], steps = 24): History => ({
    start: START,
    end: START + steps * STEP,
    step: STEP,
    series,
})

describe('chart', () => {
    it('puts each point on its step, as a share up in %, and leaves the rest null', () => {
        const c = chart(history({'path/reality': [at(0, 1), at(2, 0.5)]}, 4), ['path'])
        expect(c.times).toEqual([START, START + STEP, START + 2 * STEP, START + 3 * STEP])
        expect(c.lines).toEqual([
            {
                id: 'reality',
                slot: 0,
                values: [100, null, 50, null],
                runs: [
                    [
                        [0, 100],
                        [2, 50],
                    ],
                ],
            },
        ])
    })

    it('joins points up to two hours apart and splits beyond', () => {
        // Steps of 10 minutes: 12 apart is two hours, 13 is more.
        const c = chart(history({'path/xhttp': [at(0, 1), at(12, 1), at(25, 1)]}, 30), ['path'])
        expect(c.lines[0]?.runs).toEqual([
            [
                [0, 100],
                [12, 100],
            ],
            [[25, 100]],
        ])
    })

    it('draws a latency by the statistic asked, split where everything read was down', () => {
        const h = history({
            'leg/a/s.example.net': [at(0, 1), at(1, 0), at(2, 1), at(3, 1)],
            'leg/a/s.example.net/ms': [at(0, 1, 40), at(2, 1, 50), at(3, 1, 45)],
        })
        expect(chart(h, ['leg'], 'p90').lines).toEqual([
            {
                id: 'a/s.example.net',
                slot: 0,
                values: [80, null, 100, 90, ...Array(20).fill(null)],
                runs: [
                    [[0, 80]],
                    [
                        [2, 100],
                        [3, 90],
                    ],
                ],
            },
        ])
        expect(chart(h, ['leg'], 'max').lines[0]?.values.slice(0, 4)).toEqual([120, null, 150, 135])
    })

    it('keeps each line its slot, paths first in the order devices try them, whether it shows up or by latency', () => {
        const h = history({
            'cdn/c.example.net': [at(0, 1)],
            'path/hysteria2': [at(0, 1)],
            'path/hysteria2/ms': [at(0, 1, 90)],
            'path/xhttp': [at(0, 0)],
            'path/reality': [at(0, 1)],
            'path/reality/ms': [at(0, 1, 70)],
            'upstream/upstream-0': [at(0, 1)],
        })
        const up = chart(h, ['path', 'cdn'])
        expect(up.lines.map((l) => [l.id, l.slot])).toEqual([
            ['reality', 0],
            ['xhttp', 1],
            ['hysteria2', 2],
            ['cdn:c.example.net', 3],
        ])
        // xhttp got nothing through, so it has no latency: the others keep their slots.
        expect(chart(h, ['path'], 'p50').lines.map((l) => [l.id, l.slot])).toEqual([
            ['reality', 0],
            ['hysteria2', 2],
        ])
    })

    it('draws as many lines as the palette has slots', () => {
        const series = Object.fromEntries(Array.from({length: 10}, (_, i) => [`upstream/u-b${i}`, [at(0, 1)]]))
        expect(chart(history(series), ['upstream']).lines).toHaveLength(SLOTS)
    })
})

describe('coarser', () => {
    it('merges steps into longer ones, their mean weighted by count and their max kept', () => {
        const h = history({'path/reality': [at(0, 1, 10), {...at(1, 0.5, 30), n: 3}, at(6, 0)]}, 12)
        const c = coarser(h, 6 * STEP)
        expect([c.start, c.step]).toEqual([START, 6 * STEP])
        expect(c.series['path/reality']).toEqual([
            {at: START, n: 4, mean: 0.625, p50: 25, p90: 50, max: 90},
            {at: START + 6 * STEP, n: 1, mean: 0, p50: 0, p90: 0, max: 0},
        ])
        expect(chart(c, ['path']).lines[0]?.runs).toEqual([
            [
                [0, 62.5],
                [1, 0],
            ],
        ])
        expect(coarser(h, STEP)).toBe(h)
    })
})

describe('nearest', () => {
    it('finds the step with something read nearest the pointer, or the next one along', () => {
        const c = chart(history({'path/reality': [at(3, 1), at(10, 1)]}), ['path'])
        expect([nearest(c, 0), nearest(c, 6), nearest(c, 7), nearest(c, 23)]).toEqual([3, 3, 10, 10])
        expect([nearest(c, 3, 1), nearest(c, 3, -1), nearest(c, 10, 1)]).toEqual([10, null, null])
        expect(nearest(chart(history({}), ['path']), 5)).toBeNull()
    })
})

describe('niceMax', () => {
    it('rounds a latency axis up to 1, 2, 2.5 or 5 times a power of ten', () => {
        expect([
            niceMax([]),
            niceMax([7]),
            niceMax([120, 40]),
            niceMax([240]),
            niceMax([340]),
            niceMax([1000]),
        ]).toEqual([1, 10, 200, 250, 500, 1000])
    })
})
