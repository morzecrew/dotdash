import {describe, expect, it} from 'vitest'

import type {Machine} from '@/features/machines/api'

import {cdnDomain, cdnNamer, entryTags, pathLabel} from './cdn'

describe('CDN names', () => {
    it('goes by its domain until named, by the name its CDN has after', () => {
        expect(cdnDomain('q0.edge.example.net')).toBe('example.net')
        expect(cdnDomain('gw.example.co.uk')).toBe('example.co.uk')
        expect(cdnDomain('example.org')).toBe('example.org')
        const relay = {
            name: 'r1',
            kind: 'relay',
            relay: {cdns: [{id: 'cdn_0000000a', name: 'edge', kind: 'site', hosts: ['q0.edge.example.net']}]},
        }
        const server = {
            name: 's1',
            kind: 'server',
            server: {cdns: [{name: 'front', kind: 'site', hosts: ['s.example.net']}]},
        }
        const cdn = cdnNamer([relay, server] as unknown as Machine[])
        expect(cdn('q0.edge.example.net')).toBe('edge')
        expect(cdn('s.example.net')).toBe('front')
        expect(cdn('gw.example.org')).toBe('example.org')
        expect(pathLabel('cdn:q0.edge.example.net', cdn)).toBe('CDN · edge')
        expect(pathLabel('reality', cdn)).toBe('reality')
    })

    it("tags a relay's entries, then each CDN host by its name, keeping its host, a paused one's left out", () => {
        const name = (host: string) => (host === 'q0.edge.example.net' ? 'edge' : cdnDomain(host))
        expect(
            entryTags(
                ['reality', 'hy2 8443'],
                [
                    {
                        id: 'cdn_0000000a',
                        name: 'edge',
                        kind: 'site',
                        hosts: ['q0.edge.example.net', 'a.cdn.example.org'],
                    },
                    {kind: 'door', hosts: ['o.example.com']},
                    {id: 'cdn_0000000b', kind: 'site', hosts: ['p.example.net'], paused: true},
                ],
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
