import {describe, expect, it} from 'vitest'

import {parseCdnExtra} from './NetworkSettings'

describe('parseCdnExtra', () => {
    it('takes an object of objects by CDN name, empty as none, and refuses anything else', () => {
        expect(parseCdnExtra('  ')).toBeNull()
        expect(parseCdnExtra('{"edge.example.net": {"uplinkHTTPMethod": "GET"}}')).toEqual({
            'edge.example.net': {uplinkHTTPMethod: 'GET'},
        })
        for (const bad of ['{', '[]', '{"edge": 1}', '{"edge": []}', 'null', '"x"'])
            expect(parseCdnExtra(bad)).toBeUndefined()
    })
})
