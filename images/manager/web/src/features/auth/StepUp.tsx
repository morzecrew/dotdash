import {toast} from '@morze/ui'
import {useMutation, useQuery} from '@tanstack/react-query'
import {KeyRound} from 'lucide-react'
import {createContext, useCallback, useContext, useId, useRef, useState, type ReactNode} from 'react'

import {errorText, isCode} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'
import {PassphraseField} from '@/shared/ui/PassphraseField'

import {factorsQuery, signInWithPasskey, signInWithTotp} from './api'

/** The operator closed the step-up prompt: the action stops, and nothing needs saying. */
export class StepUpCancelled extends Error {
    // By name, not by class, for FormError: minifying renames classes.
    override name = 'StepUpCancelled'
}

type Pending = {resolve: () => void; reject: (error: Error) => void}

const Ask = createContext<() => Promise<void>>(() => Promise.reject(new StepUpCancelled()))

/**
 * The step-up prompt. Changing login factors (and, later, publishing and showing links) asks for a sign-in within
 * the last 10 minutes: the service answers 403 `manager.step_up`, this asks for the passkey, or a TOTP code and the
 * passphrase, and the action runs again. Signing in again is the step-up: it replaces the session's cookies.
 */
export function StepUpProvider({children}: {children: ReactNode}) {
    const [pending, setPending] = useState<Pending | null>(null)
    const ask = useCallback(() => new Promise<void>((resolve, reject) => setPending({resolve, reject})), [])
    const factors = useQuery({...factorsQuery, enabled: pending !== null}).data

    function close(confirmed: boolean) {
        if (confirmed) pending?.resolve()
        else pending?.reject(new StepUpCancelled())
        setPending(null)
    }

    return (
        <Ask.Provider value={ask}>
            {children}
            <DialogFrame
                size='sm'
                open={pending !== null}
                onOpenChange={(open) => !open && close(false)}
                title={en.stepUp.title}
                description={en.stepUp.description}
                footer={
                    <Button
                        variant='ghost'
                        className='ml-auto'
                        onClick={() => close(false)}
                    >
                        {en.common.cancel}
                    </Button>
                }
            >
                <div className='k-fields'>
                    {!!factors?.passkeys.length && <Passkey onDone={() => close(true)} />}
                    {!!factors?.passkeys.length && factors.totp && <div className='su-or'>{en.stepUp.or}</div>}
                    {factors?.totp && <Totp onDone={() => close(true)} />}
                </div>
            </DialogFrame>
        </Ask.Provider>
    )
}

/** The passkey, as one wide button: the browser asks for it. */
function Passkey({onDone}: {onDone: () => void}) {
    const signIn = useMutation({mutationFn: signInWithPasskey, onSuccess: onDone})
    return (
        <div className='k-field'>
            <Button
                variant='secondary'
                className='w-full'
                loading={signIn.isPending}
                onClick={() => signIn.mutate()}
            >
                <KeyRound className='k-icon' />
                {en.signIn.withPasskey}
            </Button>
            <span className='k-hint'>{en.stepUp.passkeyHint}</span>
            {signIn.error && <span className='k-error'>{errorText(signIn.error)}</span>}
        </div>
    )
}

/** The passphrase, then a code: its sixth digit signs in. Refused, the code is cleared and the passphrase kept. */
function Totp({onDone}: {onDone: () => void}) {
    const id = useId()
    const input = useRef<HTMLInputElement>(null)
    const [passphrase, setPassphrase] = useState('')
    const [code, setCode] = useState('')
    const signIn = useMutation({
        mutationFn: (c: string) => signInWithTotp(c, passphrase),
        onSuccess: onDone,
        onError: () => {
            setCode('')
            input.current?.focus()
        },
    })
    return (
        <>
            <PassphraseField
                value={passphrase}
                onChange={setPassphrase}
            />
            <div className='k-field'>
                <label
                    className='k-label'
                    htmlFor={id}
                >
                    {en.signIn.totpCode}
                </label>
                <input
                    id={id}
                    ref={input}
                    className='k-input su-code'
                    inputMode='numeric'
                    autoComplete='one-time-code'
                    maxLength={6}
                    value={code}
                    aria-invalid={(signIn.isError && !code) || undefined}
                    onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && passphrase && signIn.mutate(code)}
                    onChange={(e) => {
                        const c = e.target.value.replace(/\D/g, '').slice(0, 6)
                        setCode(c)
                        if (signIn.isError) signIn.reset()
                        if (c.length === 6 && passphrase && !signIn.isPending) signIn.mutate(c)
                    }}
                />
                {signIn.error ? (
                    <span className='k-error'>{errorText(signIn.error)}</span>
                ) : (
                    <span className='k-hint'>{en.signIn.codeHint}</span>
                )}
            </div>
        </>
    )
}

/** Runs `action`; asked for a fresh sign-in, asks for one and runs it again. */
export function useStepUp() {
    const ask = useContext(Ask)
    return useCallback(
        async <T,>(action: () => Promise<T>): Promise<T> => {
            try {
                return await action()
            } catch (error) {
                if (!isCode(error, 'manager.step_up')) throw error
                await ask()
                return action()
            }
        },
        [ask],
    )
}

/** A failed action, as a toast; a cancelled step-up says nothing. */
export function notifyError(error: unknown) {
    if (!(error instanceof StepUpCancelled)) toast({title: errorText(error), tone: 'danger'})
}
