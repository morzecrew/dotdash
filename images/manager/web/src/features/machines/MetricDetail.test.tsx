import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {cleanup, render, screen, within} from '@testing-library/react'
import {afterEach, describe, expect, it} from 'vitest'

import {networkQuery} from '@/features/network/api'

import {machinesQuery, type Machine} from './api'
import {historyQuery, SPANS, type History, type Point} from './history'
import {MetricDetailDialog, type Family} from './MetricDetail'

const STEP = 600
const END = 1_800_000_000 - (1_800_000_000 % 86_400)
const START = END - 2 * SPANS.day
/** Points over the last hours of the range, one an hour. */
const hourly = (mean: number): Point[] =>
    Array.from({length: 6}, (_, i) => ({at: END - (6 - i) * 3600, n: 1, mean, p50: 0, p90: 0, max: mean}))
const r1 = {name: 'r1', kind: 'relay', watched_by: []} as unknown as Machine

function open(family: Family, series: History['series']) {
    const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity}}})
    client.setQueryData(historyQuery('r1', 'day').queryKey, {start: START, end: END, step: STEP, series})
    client.setQueryData(machinesQuery.queryKey, [r1])
    client.setQueryData(networkQuery.queryKey, {} as never)
    render(
        <QueryClientProvider client={client}>
            <MetricDetailDialog
                machine={r1}
                family={family}
                id={family}
                span='day'
                stat='p50'
                onClose={() => undefined}
            />
        </QueryClientProvider>,
    )
}

const strip = () => screen.queryByRole('group', {name: /^CPU busy\./})

afterEach(cleanup)

describe('the CPU strip', () => {
    it('draws under another chart where the machine has CPU readings in range', () => {
        open('connected', {connected: hourly(3), cpu: hourly(64), 'cpu/si': hourly(8)})
        expect(screen.getByRole('group', {name: /^Devices connected\./})).toBeTruthy()
        expect(strip()).toBeTruthy()
    })

    it('draws under a latency chart too, on its steps', () => {
        const leg = hourly(1).map((p) => ({...p, p50: 80}))
        open('leg', {'leg/a/a1.example.net': leg, 'leg/a/a1.example.net/ms': leg, cpu: hourly(64)})
        expect(screen.getByRole('group', {name: /^Latency of its legs\./})).toBeTruthy()
        expect(strip()).toBeTruthy()
    })

    it('is not there without CPU readings', () => {
        open('connected', {connected: hourly(3)})
        expect(screen.getByRole('group', {name: /^Devices connected\./})).toBeTruthy()
        expect(strip()).toBeNull()
    })

    it('is not under the CPU’s own chart, which shows busy, softirq and steal by name', () => {
        open('cpu', {cpu: hourly(64), 'cpu/si': hourly(8), 'cpu/steal': hourly(1)})
        expect(screen.getByRole('group', {name: /^CPU\./})).toBeTruthy()
        expect(strip()).toBeNull()
        const chips = within(screen.getByRole('group', {name: 'Series'})).getAllByRole('button', {pressed: true})
        expect(chips.map((b) => b.textContent)).toEqual(['busy', 'softirq', 'steal'])
    })
})
