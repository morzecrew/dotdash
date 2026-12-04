import {cn, Meter, type Tone} from '@morze/ui'
import {ArrowBigUp, CircleX, Eye, EyeOff} from 'lucide-react'
import type {ReactNode} from 'react'
import {useId, useState, type KeyboardEvent} from 'react'

import {Button} from './Button'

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
    /** Why the last try failed, under the field ("Wrong passphrase"); the field reads invalid while it shows. */
    error?: ReactNode
}

export function PassphraseField({
    name = 'passphrase',
    label = en.passphrase.label,
    value,
    onChange,
    choosing,
    autoFocus,
    error,
}: Props) {
    const id = useId()
    const [shown, setShown] = useState(false)
    const [caps, setCaps] = useState(false)
    const score = strength(value)
    const keys = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState('CapsLock'))
    const described = [error && `${id}-error`, choosing && `${id}-hint`].filter(Boolean).join(' ')
    return (
        <div className={cn('k-field', !!error && 'is-invalid')}>
            <label
                className='k-label'
                htmlFor={id}
            >
                {label}
            </label>
            <div className='relative'>
                <input
                    id={id}
                    name={name}
                    className='k-input pr-9'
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
                    aria-invalid={!!error || undefined}
                    aria-describedby={described || undefined}
                />
                <Button
                    variant='ghost'
                    size='sm'
                    icon
                    className='absolute top-0.5 right-0.5'
                    aria-label={shown ? en.passphrase.hide : en.passphrase.show}
                    onClick={() => setShown(!shown)}
                >
                    {shown ? <EyeOff className='k-icon k-icon--sm' /> : <Eye className='k-icon k-icon--sm' />}
                </Button>
            </div>
            {error && (
                <p
                    id={`${id}-error`}
                    role='alert'
                    className='k-error'
                >
                    <CircleX className='k-icon' />
                    {error}
                </p>
            )}
            {caps && (
                <p
                    role='status'
                    className='k-hint flex items-center gap-1.5 text-(--mz-warning-text)'
                >
                    <ArrowBigUp className='k-icon k-icon--sm' />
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
                        <span className='k-hint w-16 text-right'>{value && en.passphrase.strength[score]}</span>
                    </div>
                    <p
                        id={`${id}-hint`}
                        className='k-hint'
                    >
                        {en.passphrase.hint}
                    </p>
                </>
            )}
        </div>
    )
}
