import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'

import {ApiError} from '@/shared/api/client'

import {TotpSignIn} from './SignInForms'

const signInWithTotp = vi.fn()

afterEach(cleanup)

vi.mock('./api', async (actual) => ({
    ...(await actual<typeof import('./api')>()),
    signInWithTotp: (code: string, passphrase: string) => signInWithTotp(code, passphrase),
}))

function mount() {
    const done = vi.fn()
    render(
        <QueryClientProvider client={new QueryClient()}>
            <TotpSignIn onDone={done} />
        </QueryClientProvider>,
    )
    return done
}

const code = () => screen.getByLabelText<HTMLInputElement>('Code from your authenticator app')

describe('TotpSignIn', () => {
    it('signs in on the sixth digit once the passphrase is in, taking digits alone', async () => {
        signInWithTotp.mockResolvedValueOnce({})
        const done = mount()
        fireEvent.change(screen.getByLabelText('Passphrase'), {target: {value: 'orbit candle maple tunnel'}})
        fireEvent.change(code(), {target: {value: '12 34-5'}})
        expect(code().value).toBe('12345')
        expect(signInWithTotp).not.toHaveBeenCalled()
        await act(async () => fireEvent.change(code(), {target: {value: '123456'}}))
        await waitFor(() => expect(done).toHaveBeenCalled())
        expect(signInWithTotp).toHaveBeenCalledWith('123456', 'orbit candle maple tunnel')
    })

    it('clears a refused code and keeps the passphrase', async () => {
        signInWithTotp.mockRejectedValueOnce(new ApiError(401, 'auth.invalid', 'Wrong code or passphrase'))
        mount()
        fireEvent.change(screen.getByLabelText('Passphrase'), {target: {value: 'orbit candle maple tunnel'}})
        await act(async () => fireEvent.change(code(), {target: {value: '654321'}}))
        await screen.findByText('Wrong code or passphrase')
        expect(code().value).toBe('')
        expect(document.activeElement).toBe(code())
        expect(screen.getByLabelText<HTMLInputElement>('Passphrase').value).toBe('orbit candle maple tunnel')
    })

    it('says when Caps Lock is on', () => {
        mount()
        const passphrase = screen.getByLabelText('Passphrase')
        fireEvent.keyDown(passphrase, {key: 'A', modifierCapsLock: true})
        expect(screen.getByText('Caps Lock is on')).toBeTruthy()
        fireEvent.keyUp(passphrase, {key: 'CapsLock', modifierCapsLock: false})
        expect(screen.queryByText('Caps Lock is on')).toBeNull()
    })
})
