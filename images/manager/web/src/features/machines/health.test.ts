import {describe, expect, it} from 'vitest'

import type {Machine} from './api'
import {documentLine, healthOf, pollsEvery, verdict} from './health'

const base: Machine = {
    name: 'a1',
    kind: 'server',
    settings: {kind: 'server'},
    own_credentials: false,
    groups: ['a'],
    live: true,
    joined: true,
    health: '5/5 up, row 3m',
    down: false,
    document: 'applied 4',
    document_state: 'ok',
    cert_days: 60,
}

describe('verdict', () => {
    it('reads the worst of what a machine says', () => {
        expect(verdict(base)).toBe('ok')
        expect(verdict({...base, joined: false, down: true})).toBe('idle')
        expect(verdict({...base, cert_days: 9})).toBe('warn')
        expect(verdict({...base, stale: true})).toBe('warn')
        expect(verdict({...base, problems: ['facts: unreadable']})).toBe('warn')
        expect(verdict({...base, document_state: 'pending'})).toBe('warn')
        const relay = {name: 'r1', facts: true, via: [], via_link: 'reality', spare: false, standby: false, links: []}
        expect(verdict({...base, relay: {...relay, burnt: false, burnt_for: ['mobile']}})).toBe('warn')
        expect(verdict({...base, burnt: true, cert_days: 9})).toBe('bad')
        expect(verdict({...base, document_state: 'bad'})).toBe('bad')
        expect(verdict({...base, down: true})).toBe('bad')
    })
})

describe('healthOf', () => {
    it('says a row from a newer morzer than the manager’s is why there is none', () => {
        const m = {...base, health: 'no verified row', seen: null}
        expect(healthOf(m).word).toBe('No row yet')
        expect(healthOf({...m, newer: '0.21.0'})).toEqual({
            tone: 'bad',
            word: 'Newer morzer',
            detail: 'Its fleet row comes from a newer morzer than the manager’s (0.21.0): update the manager',
        })
    })
})

describe('documentLine', () => {
    const now = 1_800_000_000
    const sync = {enabled: true, applied: {serial: 7, at: now - 240}, refused: null, fetch: 'ok'}
    const m = {...base, serial: 7, sync, published_at: now - 600}
    it('says when it applied, refused or was published, and the service’s word otherwise', () => {
        expect(documentLine(m, now)).toBe('applied 4 minutes ago')
        expect(documentLine({...m, serial: 8, published_at: now - 120}, now)).toBe(
            'sent 2 minutes ago, not applied yet',
        )
        expect(documentLine({...m, serial: 8, sync: {...sync, fetch: 'unreachable'}}, now)).toBe(
            'sent 10 minutes ago, not applied yet, last fetch unreachable',
        )
        // current: the newest it found is the one it applied already, as well as ok.
        expect(documentLine({...m, serial: 8, sync: {...sync, fetch: 'current'}}, now)).toBe(
            'sent 10 minutes ago, not applied yet',
        )
        const refused = {...sync, refused: {serial: 8, at: now - 3600, why: 'unmanageable'}}
        expect(documentLine({...m, serial: 8, sync: refused}, now)).toBe('refused 1 hour ago: unmanageable')
        expect(documentLine({...m, serial: null, document: 'none published'}, now)).toBe('none published')
        expect(documentLine({...m, sync: {...sync, enabled: false}, document: 'sync off'}, now)).toBe('sync off')
    })
})

describe('pollsEvery', () => {
    it('reads the row’s interval where it says one', () => {
        expect(pollsEvery({...base, sync: {enabled: true, interval: 120}})).toBe('polls every 2 min')
        expect(pollsEvery(base)).toBe('polls every 15 min (default)')
    })
})
