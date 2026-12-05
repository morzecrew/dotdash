import {describe, expect, it} from 'vitest'

import {scoreTitle} from './Inspector'
import {legendOf} from './TopologyPage'

describe('scoreTitle', () => {
    it('lists the risk, the network and the flags known, and leaves out what is not', () => {
        expect(scoreTitle({risk: 66, type: 'Hosting', proxy: false, vpn: true, hosting: true}).split('\n')).toEqual([
            expect.stringContaining('proxycheck.io'),
            'Risk 66 of 100',
            'Network: Hosting',
            'Listed as a VPN, hosting',
        ])
        expect(scoreTitle({risk: 3, proxy: false, vpn: false, hosting: false}).split('\n').slice(1)).toEqual([
            'Risk 3 of 100',
            'Not listed as a proxy, a VPN or hosting',
        ])
        expect(scoreTitle({type: 'Residential'}).split('\n').slice(1)).toEqual(['Network: Residential'])
    })
})

describe('legendOf', () => {
    it('leaves CDNs’ lines out: their tooltips say what solid and dashed mean', () => {
        const edges = [
            {id: 'link:r1>a', source: 'relay:r1', target: 'group:a', state: 'live'},
            {id: 'front:e', source: 'cdn:e', target: 'relay:r1', state: 'site'},
            {id: 'front:g', source: 'cdn:g', target: 'relay:r1', state: 'door'},
        ]
        expect(legendOf(edges).map((i) => i.key)).toEqual(['calm'])
    })
})
