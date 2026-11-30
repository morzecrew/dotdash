import {Button, Field, Input, Label} from '@morze/ui'
import {useMutation} from '@tanstack/react-query'
import {Fingerprint} from 'lucide-react'
import {useId, useState} from 'react'

import {en} from '@/shared/i18n/en'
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

/** A code and the passphrase: a TOTP code, a recovery code, or the code from the log. */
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
    const [code, setCode] = useState('')
    const [passphrase, setPassphrase] = useState('')
    const signIn = useMutation({mutationFn: () => send(code.trim(), passphrase), onSuccess: onDone})
    return (
        <form
            className='flex flex-col gap-4'
            onSubmit={(e) => {
                e.preventDefault()
                signIn.mutate()
            }}
        >
            <Field>
                <Label htmlFor={id}>{label}</Label>
                <Input
                    id={id}
                    name='code'
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    required
                    autoFocus
                    autoComplete={numeric ? 'one-time-code' : 'off'}
                    {...(numeric
                        ? {
                              inputMode: 'numeric',
                              pattern: '\\d{6}',
                              maxLength: 6,
                              className: 'font-mono tracking-[0.3em]',
                          }
                        : {maxLength: 64, className: 'font-mono'})}
                />
            </Field>
            <PassphraseField
                value={passphrase}
                onChange={setPassphrase}
            />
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
