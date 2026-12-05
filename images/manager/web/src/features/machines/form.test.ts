import {describe, expect, it} from 'vitest'

import {offable} from './MachineForm'

describe('offable', () => {
    it('offers the paths a relay serves, REALITY always, and any already off', () => {
        expect(offable(['reality', 'xhttp', 'hy2 443'], [])).toEqual(['reality', 'xhttp', 'hysteria2'])
        // CDN links only hides REALITY from its entries; it is still served.
        expect(offable(['mkcp 8447'], ['xhttp'])).toEqual(['reality', 'xhttp', 'mkcp'])
        expect(offable(undefined, [])).toEqual(['reality', 'xhttp', 'mkcp', 'hysteria2'])
    })
})
