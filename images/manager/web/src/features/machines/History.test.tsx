import {cleanup, render, screen} from '@testing-library/react'
import {afterEach, describe, expect, it} from 'vitest'

import {machineSection, Toolbar} from './History'
import type {History, Point} from './history'

const bar = (canary: string, all?: string) =>
    render(
        <Toolbar
            span='day'
            onSpan={() => undefined}
            canary={canary}
            all={all}
            watchers={['c1', 'c2']}
            onCanary={() => undefined}
        />,
    )

afterEach(cleanup)

describe('Toolbar', () => {
    it('offers every canary as one where it is a choice, and picks it with none picked', () => {
        bar('', 'Every canary')
        expect(screen.getByRole('button', {name: 'As read by: Every canary'})).toBeTruthy()
    })

    it('has no canary picker with none picked and every canary no choice', () => {
        bar('')
        expect(screen.queryByRole('button', {name: /^As read by/})).toBeNull()
    })
})

const STEP = 600
const START = 1_800_000_000 - (1_800_000_000 % 86_400)
const point = (i: number, mean: number): Point => ({at: START + i * STEP, n: 1, mean, p50: 0, p90: 0, max: mean})
const span = (series: History['series']): History => ({start: START, end: START + 6 * STEP, step: STEP, series})
/** The Machine section of a range whose latest busy and steal are these, and its memory in use 40 %. */
const machine = (busy: number, steal: number) => {
    const h = span({cpu: [point(0, 50), point(5, busy)], 'cpu/steal': [point(5, steal)], mem: [point(5, 40)]})
    return machineSection(h, span({}), h)
}

describe('machineSection', () => {
    it('shows CPU and Memory with readings, steal in the CPU foot', () => {
        const [s] = machine(42, 3)
        expect(s?.title).toBe('Machine')
        expect(s?.items?.map((c) => [c.title, c.value, c.unit, c.foot, c.readings])).toEqual([
            ['CPU', 42, '%', 'steal 3 %', 2],
            ['Memory', 40, '%', undefined, 1],
        ])
    })

    it('shows nothing, and says nothing, without readings in range', () => {
        expect(machineSection(span({}), span({}), span({}))).toEqual([])
    })

    it('marks the CPU at busy 90 % or steal 10 %, each saying why, and not at 89 or 9', () => {
        const cpu = (busy: number, steal: number) => machine(busy, steal)[0]?.items?.[0]
        expect([cpu(89, 9)?.tone, cpu(89, 9)?.hint]).toEqual([undefined, undefined])
        expect(cpu(90, 9)).toMatchObject({tone: 'warn', hint: expect.stringMatching(/^CPU busy 90 % or more/)})
        expect(cpu(89, 10)).toMatchObject({tone: 'warn', hint: expect.stringMatching(/^Steal 10 % or more/)})
        expect(cpu(95, 12)?.hint).toBe(
            'CPU busy 90 % or more: the machine is at its limit. A bigger machine, or lighter paths, lowers it. ' +
                'Steal 10 % or more: the provider is taking CPU this machine was sold.',
        )
    })
})
