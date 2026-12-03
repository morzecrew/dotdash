import {Button, Field, FieldHint, Input, Label} from '@morze/ui'
import {useMutation} from '@tanstack/react-query'
import {Fingerprint} from 'lucide-react'
import {useId, useRef, useState} from 'react'

import {en} from '@/shared/i18n/en'
import {CodeCells} from '@/shared/ui/CodeCells'
import {FormError} from '@/shared/ui/FormError'
import {PassphraseField} from '@/shared/ui/PassphraseField'

import {signInWithCode, signInWithPasskey, signInWithTotp} from './api'

type Props = {onDone: () => void}

export function PasskeySignIn({onDone}: Props) {
    const signIn = useMutation({mutationFn: signInWithPasskey, onSuccess: onDone})
    return (
        <div className='flex flex-col gap-4'>
            <Button
                size='lg'
                loading={signIn.isPending}
                onClick={() => signIn.mutate()}
            >
                <Fingerprint />
                {en.signIn.withPasskey}
            </Button>
            <p className='text-center text-sm text-(--mz-text-dim)'>{en.signIn.passkeyHint}</p>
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
            <Field>
                <Label htmlFor={id}>{label}</Label>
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
                        <FieldHint>{en.signIn.codeHint}</FieldHint>
                    </>
                ) : (
                    <Input
                        id={id}
                        ref={codeInput}
                        name='code'
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        required
                        autoComplete='off'
                        maxLength={64}
                        className='font-mono'
                    />
                )}
            </Field>
            <FormError error={signIn.error} />
            <Button
                type='submit'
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
