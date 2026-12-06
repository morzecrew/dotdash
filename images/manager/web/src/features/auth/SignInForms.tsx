import {useMutation} from '@tanstack/react-query'
import {KeyRound} from 'lucide-react'
import {useId, useRef, useState} from 'react'

import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {CodeCells} from '@/shared/ui/CodeCells'
import {FormError} from '@/shared/ui/FormError'
import {PassphraseField} from '@/shared/ui/PassphraseField'

import {signInWithCode, signInWithPasskey, signInWithTotp} from './api'

type Props = {onDone: () => void}

export function PasskeySignIn({onDone}: Props) {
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
            <span className='k-hint'>{en.signIn.passkeyHint}</span>
            <FormError error={signIn.error} />
        </div>
    )
}

/**
 * The passphrase, then a code: a TOTP code, a recovery code, or the code from the log. The passphrase comes first, so
 * a TOTP code, good for 30 seconds, is typed last, and its sixth digit signs in. Refused, the code is cleared for the
 * next one and the passphrase kept.
 */
export function CodeForm({
    onDone,
    label,
    submit,
    send,
    numeric,
}: Props & {
    label: string
    submit: string
    send: (code: string, passphrase: string) => Promise<unknown>
    numeric?: boolean
}) {
    const id = useId()
    const codeInput = useRef<HTMLInputElement>(null)
    const [code, setCode] = useState('')
    const [passphrase, setPassphrase] = useState('')
    const signIn = useMutation({
        mutationFn: (c: string) => send(c.trim(), passphrase),
        onSuccess: onDone,
        onError: () => {
            setCode('')
            codeInput.current?.focus()
        },
    })
    return (
        <form
            className='flex flex-col gap-4'
            onSubmit={(e) => {
                e.preventDefault()
                signIn.mutate(code)
            }}
        >
            <PassphraseField
                value={passphrase}
                onChange={setPassphrase}
                autoFocus
            />
            <div className='k-field'>
                <label
                    className='k-label'
                    htmlFor={id}
                >
                    {label}
                </label>
                {numeric ? (
                    <>
                        <CodeCells
                            id={id}
                            inputRef={codeInput}
                            value={code}
                            invalid={signIn.isError && !code}
                            onChange={(c) => {
                                setCode(c)
                                if (signIn.isError) signIn.reset()
                                if (c.length === 6 && passphrase && !signIn.isPending) signIn.mutate(c)
                            }}
                        />
                        <span className='k-hint'>{en.signIn.codeHint}</span>
                    </>
                ) : (
                    <input
                        id={id}
                        ref={codeInput}
                        name='code'
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        required
                        autoComplete='off'
                        maxLength={64}
                        className='k-input font-mono'
                    />
                )}
            </div>
            <FormError error={signIn.error} />
            <Button
                type='submit'
                variant='secondary'
                className='w-full'
                loading={signIn.isPending}
            >
                {submit}
            </Button>
        </form>
    )
}

export const TotpSignIn = ({onDone}: Props) => (
    <CodeForm
        onDone={onDone}
        label={en.signIn.totpCode}
        submit={en.signIn.submit}
        send={signInWithTotp}
        numeric
    />
)

export const RecoveryCodeSignIn = ({onDone}: Props) => (
    <CodeForm
        onDone={onDone}
        label={en.signIn.recoveryCodeLabel}
        submit={en.signIn.submit}
        send={signInWithCode}
    />
)
