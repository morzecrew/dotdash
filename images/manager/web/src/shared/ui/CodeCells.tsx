import {cn} from '@morze/ui'
import {useState, type Ref} from 'react'

type Props = {
    id: string
    value: string
    onChange: (value: string) => void
    autoFocus?: boolean
    invalid?: boolean
    inputRef?: Ref<HTMLInputElement>
}

/**
 * A six-digit code drawn as six cells over one real input: pasting, the phone's and password managers' one-time-code
 * fill, and screen readers see a single field. Takes digits alone.
 */
export function CodeCells({id, value, onChange, autoFocus, invalid, inputRef}: Props) {
    const [focused, setFocused] = useState(false)
    const cell = (i: number) => {
        const active = focused && i === value.length
        return (
            <span
                key={i}
                className={cn(
                    'flex h-14 min-w-0 flex-1 items-center justify-center rounded-(--mz-radius) border bg-(--mz-surface-2) font-mono text-2xl font-semibold transition-colors',
                    invalid
                        ? 'border-(--mz-danger)'
                        : active
                          ? 'border-(--mz-primary) ring-3 ring-(--mz-primary)/25'
                          : value[i]
                            ? 'border-(--mz-border-strong)'
                            : 'border-(--mz-border)',
                )}
            >
                {value[i] ?? (active && <span className='h-6 w-0.5 animate-pulse bg-(--mz-primary)' />)}
            </span>
        )
    }
    return (
        <div className='relative'>
            <div
                aria-hidden
                className='flex items-center gap-2'
            >
                {[0, 1, 2].map(cell)}
                <span className='h-0.5 w-2.5 shrink-0 rounded-full bg-(--mz-border-strong)' />
                {[3, 4, 5].map(cell)}
            </div>
            <input
                id={id}
                ref={inputRef}
                name='code'
                value={value}
                onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                inputMode='numeric'
                autoComplete='one-time-code'
                pattern='\d{6}'
                maxLength={6}
                required
                autoFocus={autoFocus}
                aria-invalid={invalid || undefined}
                className='absolute inset-0 size-full cursor-text text-base caret-transparent opacity-0'
            />
        </div>
    )
}
