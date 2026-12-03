import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Separator, toast} from '@morze/ui'
import {useQuery} from '@tanstack/react-query'
import {createContext, useCallback, useContext, useState, type ReactNode} from 'react'

import {errorText, isCode} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

import {factorsQuery} from './api'
import {PasskeySignIn, TotpSignIn} from './SignInForms'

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
            <Dialog
                open={pending !== null}
                onOpenChange={(open) => !open && close(false)}
            >
                <DialogContent size='sm'>
                    <DialogHeader>
                        <DialogTitle>{en.stepUp.title}</DialogTitle>
                        <DialogDescription>{en.stepUp.description}</DialogDescription>
                    </DialogHeader>
                    <div className='flex flex-col gap-5'>
                        {!!factors?.passkeys.length && <PasskeySignIn onDone={() => close(true)} />}
                        {!!factors?.passkeys.length && factors.totp && <Separator />}
                        {factors?.totp && <TotpSignIn onDone={() => close(true)} />}
                    </div>
                </DialogContent>
            </Dialog>
        </Ask.Provider>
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
