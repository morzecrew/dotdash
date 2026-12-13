import {cleanup, render, screen} from '@testing-library/react'
import {afterEach, describe, expect, it} from 'vitest'

import type {Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

import {CleanIpLink, NoKeys} from './Exit'

type Server = Schemas['ServerNode']

const server = (over: Partial<Server> = {}): Server => ({
    name: 'a1',
    group: 'a',
    facts: true,
    burnt: false,
    exit: '203.0.113.7',
    exit_ip: '203.0.113.7',
    ...over,
})

afterEach(cleanup)

describe('an exit kept from lookups', () => {
    it('links no report on CleanIP, maybe a server’s own address, and says why', () => {
        const s = server({exit_kept: 'direct'})
        render(
            <>
                <CleanIpLink server={s} />
                <NoKeys server={s} />
            </>,
        )
        expect(screen.queryByRole('link')).toBeNull()
        expect(screen.getByText(en.exit.kept.direct)).toBeTruthy()
    })

    it('while a proxy’s exit links its report', () => {
        render(<CleanIpLink server={server()} />)
        expect(screen.getByRole('link').getAttribute('href')).toBe('https://cleanip.io/203.0.113.7')
    })
})
