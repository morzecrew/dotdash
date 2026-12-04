import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {useEffect} from 'react'
import {describe, expect, it, vi} from 'vitest'

import {ApiError} from '@/shared/api/client'

import {StepUpCancelled, StepUpProvider, useStepUp} from './StepUp'

const signInWithTotp = vi.fn(async (code: string, passphrase: string) => ({code, passphrase}))

vi.mock('./api', async (actual) => ({
    ...(await actual<typeof import('./api')>()),
    factorsQuery: {queryKey: ['auth', 'factors'], queryFn: async () => ({passkeys: [], totp: true, recovery_codes: 0})},
    signInWithTotp: (code: string, passphrase: string) => signInWithTotp(code, passphrase),
}))

/** Runs action through the step-up once mounted, and keeps what came of it. */
function Run({action, result}: {action: () => Promise<string>; result: (outcome: unknown) => void}) {
    const stepUp = useStepUp()
    useEffect(() => {
        stepUp(action).then(result, result)
    }, [stepUp, action, result])
    return null
}

function mount(action: () => Promise<string>) {
    const result = vi.fn()
    render(
        <QueryClientProvider client={new QueryClient()}>
            <StepUpProvider>
                <Run
                    action={action}
                    result={result}
                />
            </StepUpProvider>
        </QueryClientProvider>,
    )
    return result
}

const stepUpAsked = () => new ApiError(403, 'manager.step_up', 'Sign in again')

describe('useStepUp', () => {
    it('asks for a sign-in on a 403 manager.step_up, then runs the action again', async () => {
        const action = vi.fn().mockRejectedValueOnce(stepUpAsked()).mockResolvedValueOnce('done')
        const result = mount(action)

        await screen.findByText('Confirm it is you')
        fireEvent.change(screen.getByLabelText('Passphrase'), {target: {value: 'orbit candle maple tunnel'}})
        // No submit button: the sixth digit signs in.
        await act(async () =>
            fireEvent.change(screen.getByLabelText('Code from your authenticator app'), {target: {value: '123456'}}),
        )

        await waitFor(() => expect(result).toHaveBeenCalledWith('done'))
        expect(signInWithTotp).toHaveBeenCalledWith('123456', 'orbit candle maple tunnel')
        expect(action).toHaveBeenCalledTimes(2)
    })

    it('stops when the prompt is closed, and passes any other failure through', async () => {
        const result = mount(vi.fn().mockRejectedValue(stepUpAsked()))
        await screen.findByText('Confirm it is you')
        fireEvent.keyDown(document.activeElement ?? document.body, {key: 'Escape'})
        await waitFor(() => expect(result.mock.calls[0]?.[0]).toBeInstanceOf(StepUpCancelled))

        const other = new ApiError(409, 'manager.last_factor', null)
        const passed = mount(vi.fn().mockRejectedValue(other))
        await waitFor(() => expect(passed).toHaveBeenCalledWith(other))
    })
})
