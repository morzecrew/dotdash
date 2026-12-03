import {render} from '@testing-library/react'
import {describe, expect, it} from 'vitest'

import {RemoveScrollBar} from './scrollLock'

describe('RemoveScrollBar', () => {
    it('counts the modals holding the lock on <body>, and lets go with the last', () => {
        const first = render(<RemoveScrollBar />)
        const second = render(<RemoveScrollBar />)
        expect(document.body.getAttribute('data-scroll-locked')).toBe('2')
        first.unmount()
        expect(document.body.getAttribute('data-scroll-locked')).toBe('1')
        second.unmount()
        expect(document.body.hasAttribute('data-scroll-locked')).toBe(false)
        // No <style> element: the service's CSP would refuse it.
        expect(document.querySelector('style')).toBeNull()
    })
})
