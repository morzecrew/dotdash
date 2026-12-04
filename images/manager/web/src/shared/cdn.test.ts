import {describe, expect, it} from 'vitest'

import type {Machine} from '@/features/machines/api'

import {cdnDomain, cdnNamer, entryTags, pathLabel} from './cdn'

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

    it("names each CDN in a relay's entries, keeping its host, and leaves the rest", () => {
        const name = (host: string) => (host === 'q0.edge.example.net' ? 'edge' : cdnDomain(host))
        expect(
            entryTags(
                ['reality', 'hy2 8443', 'cdn q0.edge.example.net,a.cdn.example.org', 'origin o.example.com'],
                name,
            ),
        ).toEqual([
            {label: 'reality'},
            {label: 'hy2 8443'},
            {label: 'cdn · edge', host: 'q0.edge.example.net'},
            {label: 'cdn · example.org', host: 'a.cdn.example.org'},
            {label: 'origin · example.com', host: 'o.example.com'},
        ])
    })
})
