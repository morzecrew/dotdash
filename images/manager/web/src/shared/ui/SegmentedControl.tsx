import {cn} from '@morze/ui'
import type {ReactNode} from 'react'

export type Segment<T extends string> = {value: T; label: ReactNode; count?: number}

type Props<T extends string> = {
    value: T
    onChange: (value: T) => void
    options: Segment<T>[]
    'aria-label': string
    className?: string
}

/** One choice of a few, for a range or a filter: "1 h · 24 h · 7 d", "All 7 · Servers 3". */
export function SegmentedControl<T extends string>({value, onChange, options, className, ...props}: Props<T>) {
    return (
        <div
            role='group'
            aria-label={props['aria-label']}
            className={cn('k-seg', className)}
        >
            {options.map((o) => (
                <button
                    key={o.value}
                    type='button'
                    className='k-seg__item'
                    aria-pressed={o.value === value}
                    onClick={() => onChange(o.value)}
                >
                    {o.label}
                    {o.count != null && <span className='k-seg__count'>{o.count}</span>}
                </button>
            ))}
        </div>
    )
}
