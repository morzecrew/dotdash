import {Button, Field, FieldHint, Input, Label, Meter, type Tone} from '@morze/ui'
import {ArrowBigUp, Eye, EyeOff} from 'lucide-react'
import {useId, useState, type KeyboardEvent} from 'react'

import {en} from '@/shared/i18n/en'

import {strength} from './passphrase'

const TONES: Tone[] = ['danger', 'danger', 'warning', 'success']

type Props = {
    name?: string
    label?: string
    value: string
    onChange: (value: string) => void
    /** A new passphrase: its strength under it, and the browser offers to keep it. */
    choosing?: boolean
    autoFocus?: boolean
}

export function PassphraseField({
    name = 'passphrase',
    label = en.passphrase.label,
    value,
    onChange,
    choosing,
    autoFocus,
}: Props) {
    const id = useId()
    const [shown, setShown] = useState(false)
    const [caps, setCaps] = useState(false)
    const score = strength(value)
    const keys = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState('CapsLock'))
    return (
        <Field>
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                name={name}
                type={shown ? 'text' : 'password'}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={keys}
                onKeyUp={keys}
                onBlur={() => setCaps(false)}
                autoComplete={choosing ? 'new-password' : 'current-password'}
                minLength={choosing ? 12 : undefined}
                maxLength={1024}
                required
                autoFocus={autoFocus}
                aria-describedby={choosing ? `${id}-hint` : undefined}
                end={
                    <Button
                        type='button'
                        variant='ghost'
                        size='icon-xs'
                        aria-label={shown ? en.passphrase.hide : en.passphrase.show}
                        onClick={() => setShown(!shown)}
                    >
                        {shown ? <EyeOff /> : <Eye />}
                    </Button>
                }
            />
            {caps && (
                <p
                    role='status'
                    className='flex items-center gap-1.5 text-sm text-(--mz-warning-text)'
                >
                    <ArrowBigUp className='size-4' />
                    {en.passphrase.capsLock}
                </p>
            )}
            {choosing && (
                <>
                    <div className='flex items-center gap-3'>
                        <Meter
                            className='flex-1'
                            value={value ? score + 1 : 0}
                            max={4}
                            tone={TONES[score]}
                            aria-label={en.passphrase.strengthLabel}
                        />
                        <span className='w-16 text-right text-xs text-(--mz-text-dim)'>
                            {value && en.passphrase.strength[score]}
                        </span>
                    </div>
                    <FieldHint id={`${id}-hint`}>{en.passphrase.hint}</FieldHint>
                </>
            )}
        </Field>
    )
}
