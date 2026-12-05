import {cn} from '@morze/ui'
import {Search} from 'lucide-react'

import {en} from '@/shared/i18n/en'

import {EmptyState} from './EmptyState'

/**
 * A list's filter by words, at its toolbar's end: what it matches is its label and its placeholder, wide enough for it
 * (`className`, w-50 by default).
 */
export function SearchField({
    label,
    value,
    onChange,
    className = 'w-50',
}: {
    label: string
    value?: string
    onChange: (q: string | undefined) => void
    className?: string
}) {
    return (
        <div className={cn('k-input-icon', className)}>
            <Search className='k-icon' />
            <input
                className='k-input'
                type='search'
                aria-label={label}
                placeholder={label}
                value={value ?? ''}
                onChange={(e) => onChange(e.target.value || undefined)}
            />
        </div>
    )
}

/** A filtered list with nothing left: says so, and Clear filters. */
export function NoMatch({title, onClear}: {title: string; onClear: () => void}) {
    return (
        <EmptyState title={title}>
            <button
                type='button'
                className='k-btn k-btn--link'
                onClick={onClear}
            >
                {en.machines.clear}
            </button>
        </EmptyState>
    )
}
