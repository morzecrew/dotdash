import {describe, expect, it} from 'vitest'

import type {Machine} from './api'
import {healthOf} from './health'
import {checkName, checkRename} from './MachineEdit'
import {compareVersions, takesRelease, ticketWhy, updateOffer} from './release'

const base: Machine = {
    name: 'r1',
    kind: 'relay',
    settings: {kind: 'relay'},
    own_credentials: false,
    groups: ['a'],
    live: true,
    joined: true,
    health: '5/5 up',
    down: false,
    document: 'applied 4',
    document_state: 'ok',
    release: '0.25.0',
    seen: '5/5 up, row 1m',
    seen_at: 1_800_000_000,
    services: 5,
    running: 5,
}
const channel = (version: string, rollback_safe = true, state: 'ok' | 'stale' | 'unknown' = 'ok') => ({
    channel: 'stable',
    state,
    newest: {version, released_at: 0, rollback_safe, unattended: true},
})

describe('updateOffer', () => {
    it('compares releases as numbers', () => {
        expect(compareVersions('0.10.0', '0.9.1')).toBe(1)
        expect(compareVersions('0.26.0', '0.26.0')).toBe(0)
        expect(compareVersions('0.25.1', '0.26.0')).toBe(-1)
    })
    it('offers the newer of what its channel staged and its channel’s newest, either above what it runs', () => {
        expect(updateOffer(base, null)).toBeNull()
        expect(updateOffer({...base, staged: '0.26.0', staged_rollback_safe: false}, null)).toEqual({
            version: '0.26.0',
            from: 'staged',
            rollbackSafe: false,
            produces: 0,
        })
        expect(updateOffer({...base, staged: '0.26.0'}, channel('0.27.0'))).toEqual({
            version: '0.27.0',
            from: 'channel',
            rollbackSafe: true,
            unattended: true,
        })
        expect(updateOffer(base, channel('0.25.0'))).toBeNull()
        expect(updateOffer(base, channel('0.27.0', true, 'unknown'))).toBeNull()
        expect(updateOffer({...base, joined: false}, channel('0.27.0'))).toBeNull()
        expect(updateOffer({...base, release: null}, channel('0.27.0'))).toBeNull()
        expect(updateOffer({...base, removed: true}, channel('0.27.0'))).toBeNull()
    })
})

describe('ticketWhy', () => {
    const offer = {version: '0.27.0', from: 'staged', rollbackSafe: true} as const
    const takes = {...base, morzer: '0.21.0', sync: {enabled: true}}
    it('reads morzer 0.21 and later as taking a named release', () => {
        expect([null, '', '0.20.9', '0.21.0', '0.30.1', '1.0.0'].map(takesRelease)).toEqual([
            false,
            false,
            false,
            true,
            true,
            true,
        ])
    })
    it('goes through the document unless the release or the machine needs a ticket', () => {
        expect(ticketWhy(takes, offer, false)).toBeNull()
        expect(ticketWhy(takes, {...offer, rollbackSafe: null}, false)).toBeNull()
        expect(ticketWhy(takes, {...offer, rollbackSafe: false}, false)).toBe('needsYou')
        expect(ticketWhy(takes, {...offer, unattended: false}, false)).toBe('needsYou')
        expect(ticketWhy({...takes, morzer: '0.20.1'}, offer, false)).toBe('morzer')
        expect(ticketWhy({...takes, morzer: null}, offer, false)).toBe('morzer')
        expect(ticketWhy({...takes, sync: {enabled: false}}, offer, false)).toBe('syncOff')
        const refused = {enabled: true, release: {version: '0.26.0', hold: false, state: 'refused', why: 'not-allowed'}}
        expect(ticketWhy({...takes, sync: refused}, offer, false)).toBe('notAllowed')
        expect(
            ticketWhy({...takes, sync: {...refused, release: {...refused.release, why: 'gate'}}}, offer, false),
        ).toBeNull()
        expect(ticketWhy(takes, offer, true)).toBe('held')
    })
    it('leaves to you a release moving its data past the generation the one it runs reads', () => {
        const kuma = {...takes, schema_max: 1}
        const out = {...channel('0.27.0'), newest: {...channel('0.27.0').newest, database_schema_produces: 2}}
        expect(updateOffer(kuma, out)?.produces).toBe(2)
        const two = {...offer, from: 'channel', unattended: true, produces: 2} as const
        expect(ticketWhy(kuma, two, false)).toBe('generation')
        expect(ticketWhy(kuma, {...two, produces: 1}, false)).toBeNull()
        expect(ticketWhy({...kuma, schema_max: 0}, two, false)).toBe('generation')
        expect(ticketWhy({...kuma, schema_max: 0}, {...two, produces: 0}, false)).toBeNull()
        expect(ticketWhy({...kuma, schema_max: null}, two, false)).toBe('generation')
        expect(ticketWhy({...kuma, schema_max: null}, {...two, produces: 1}, false)).toBeNull()
        expect(ticketWhy(kuma, {...two, rollbackSafe: false}, false)).toBe('needsYou')
    })
})

describe('healthOf', () => {
    it('is plain when well, and the worst of what is wrong otherwise', () => {
        const now = 1_800_000_060
        expect(healthOf(base, now)).toMatchObject({tone: 'ok', word: 'Healthy'})
        expect(healthOf({...base, joined: false}, now)).toMatchObject({tone: 'unknown', word: 'Not joined'})
        expect(healthOf({...base, stale: true, seen_at: now - 3 * 3600}, now)).toMatchObject({
            tone: 'bad',
            word: 'Stale · 3 h',
        })
        expect(healthOf({...base, running: 4}, now)).toMatchObject({tone: 'bad', word: '4 of 5 running'})
        expect(healthOf({...base, cert_days: 9}, now)).toMatchObject({tone: 'warn', word: 'Certificate in 9 days'})
    })
})

describe('checkRename', () => {
    it('checks a name as it is typed', () => {
        const names = ['r1', 'a1']
        expect(checkRename('r1', base, names).ok).toBe(false)
        expect(checkRename('a1', base, names)).toEqual({ok: false, hint: 'a1 is another machine’s name'})
        expect(checkRename('-r', base, names).ok).toBe(false)
        expect(checkRename('r'.repeat(25), base, names).ok).toBe(false)
        expect(checkRename('r'.repeat(25), {...base, kind: 'server'}, names).ok).toBe(true)
        expect(checkRename('north', base, names)).toEqual({ok: true, hint: 'Free'})
        expect(checkName('a1', 'canary', names)).toEqual({ok: false, hint: 'a1 is another machine’s name'})
        expect(checkName('r'.repeat(25), 'relay', names).ok).toBe(false)
    })
})
