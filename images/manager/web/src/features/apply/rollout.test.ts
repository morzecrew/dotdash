import {describe, expect, it} from 'vitest'

import type {Machine} from '@/features/machines/api'

import type {Deployment} from './api'
import {LINGER, rollout} from './rollout'

const machine = (name: string, sync: Omit<NonNullable<Machine['sync']>, 'enabled'>): Machine => ({
    name,
    kind: 'server',
    settings: {kind: 'server'},
    own_credentials: false,
    groups: ['a'],
    live: true,
    joined: true,
    health: '',
    down: false,
    document: '',
    document_state: 'ok',
    sync: {enabled: true, ...sync},
})

const at = 1_000
const deployment: Deployment = {
    at,
    cause: 'publish',
    revision: 42,
    machines: [
        {name: 'a1', kind: 'server', serial: 10, state: 'sent', changes: []},
        {name: 'a2', kind: 'server', serial: 20, state: 'sent', changes: []},
        {name: 'r1', kind: 'relay', serial: 30, state: 'sent', changes: []},
        {name: 'r2', kind: 'relay', state: 'failed', why: 'no serial', changes: []},
        {name: 'c1', kind: 'canary', serial: 5, state: 'applied', at: at + 30, changes: []},
    ],
}

describe('rollout', () => {
    it('reads each row again for what the log has not settled', () => {
        const r = rollout(
            deployment,
            [
                machine('a1', {applied: {serial: 10, at: at + 60}}),
                machine('a2', {refused: {serial: 20, at: at + 70, step: 'apply', why: 'needs morzer 0.21'}}),
                machine('r1', {applied: {serial: 29}}),
            ],
            at + 90,
        )
        expect(r.rows.map((x) => [x.name, x.step])).toEqual([
            ['a1', 'applied'],
            ['a2', 'refused'],
            ['r1', 'waiting'],
            ['r2', 'failed'],
            ['c1', 'applied'],
        ])
        expect(r.rows[1]?.why).toBe('needs morzer 0.21')
        // The failed one never went out: neither done nor counted.
        expect([r.done, r.of, r.refused, r.active]).toEqual([3, 4, 1, true])
    })

    it('takes a later document as superseding, as the log does', () => {
        const r = rollout(deployment, [machine('r1', {applied: {serial: 31, at: at + 5}})], at + 10)
        expect(r.rows.find((x) => x.name === 'r1')?.step).toBe('superseded')
        const refusedLater = rollout(deployment, [machine('r1', {refused: {serial: 33}})], at + 10)
        expect(refusedLater.rows.find((x) => x.name === 'r1')?.step).toBe('superseded')
    })

    it('a machine that took it and installs the release it names: updating, not done, until its page says so', () => {
        const a1 = {...machine('a1', {applied: {serial: 10, at: at + 5}}), updating: '0.33.0'}
        const c1 = {...machine('c1', {}), updating: '0.33.0'}
        const r = rollout(deployment, [a1, c1], at + 10)
        expect(r.rows.find((x) => x.name === 'a1')).toMatchObject({step: 'updating', why: '0.33.0'})
        // The log had it applied already: the same.
        expect(r.rows.find((x) => x.name === 'c1')?.step).toBe('updating')
        expect([r.done, r.of]).toEqual([0, 4])
        const over = rollout(deployment, [{...a1, updating: null}], at + 10)
        expect(over.rows.find((x) => x.name === 'a1')?.step).toBe('applied')
    })

    it('stays on top for LINGER after the last machine took it, then folds', () => {
        const all = [10, 20, 30].map((serial, i) =>
            machine(['a1', 'a2', 'r1'][i] ?? '', {applied: {serial, at: at + 100}}),
        )
        expect(rollout(deployment, all, at + 100 + LINGER - 1).active).toBe(true)
        expect(rollout(deployment, all, at + 100 + LINGER).active).toBe(false)
    })
})
