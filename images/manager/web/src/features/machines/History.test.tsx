import {cleanup, render, screen} from '@testing-library/react'
import {afterEach, describe, expect, it} from 'vitest'

import {Toolbar} from './History'

const bar = (canary: string, all?: string) =>
    render(
        <Toolbar
            span='day'
            onSpan={() => undefined}
            canary={canary}
            all={all}
            watchers={['c1', 'c2']}
            onCanary={() => undefined}
        />,
    )

afterEach(cleanup)

describe('Toolbar', () => {
    it('offers every canary as one where it is a choice, and picks it with none picked', () => {
        bar('', 'Every canary')
        expect(screen.getByRole('button', {name: 'As read by: Every canary'})).toBeTruthy()
    })

    it('has no canary picker with none picked and every canary no choice', () => {
        bar('')
        expect(screen.queryByRole('button', {name: /^As read by/})).toBeNull()
    })
})
