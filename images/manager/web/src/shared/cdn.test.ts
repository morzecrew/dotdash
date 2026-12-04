import {describe, expect, it} from 'vitest'

import type {Machine} from '@/features/machines/api'

import {cdnDomain, cdnNamer, pathLabel} from './cdn'

describe('CDN names', () => {
    it('goes by its domain until named, by the name its relay gives it after', () => {
        expect(cdnDomain('q0.edge.example.net')).toBe('example.net')
        expect(cdnDomain('gw.example.co.uk')).toBe('example.co.uk')
        expect(cdnDomain('example.org')).toBe('example.org')
        const relay = {name: 'r1', kind: 'relay', settings: {kind: 'relay', cdn_names: {'q0.edge.example.net': 'edge'}}}
        const cdn = cdnNamer([relay as unknown as Machine])
        expect(cdn('q0.edge.example.net')).toBe('edge')
        expect(cdn('gw.example.org')).toBe('example.org')
        expect(pathLabel('cdn:q0.edge.example.net', cdn)).toBe('CDN · edge')
        expect(pathLabel('reality', cdn)).toBe('reality')
    })
})
