import {describe, expect, it} from 'vitest'

import type {Machine} from './api'
import {verdict} from './health'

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
        expect(verdict({...base, burnt: true, cert_days: 9})).toBe('bad')
        expect(verdict({...base, document_state: 'bad'})).toBe('bad')
        expect(verdict({...base, down: true})).toBe('bad')
    })
})
