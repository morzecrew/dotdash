import {describe, expect, it} from 'vitest'

import {legendOf} from './TopologyPage'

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
