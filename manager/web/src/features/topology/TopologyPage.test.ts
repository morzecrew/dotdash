import {describe, expect, it} from 'vitest'

import {scoreTitle} from './TopologyPage'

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
