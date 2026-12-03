import {cn} from '@morze/ui'
import type {ReactNode} from 'react'

import {en} from '@/shared/i18n/en'

/** Dense label and value pairs, for a facts rail or an inspector. */
export function KeyValueList({children, className}: {children: ReactNode; className?: string}) {
    return (
        <dl
            className={cn(
                'grid grid-cols-[minmax(6rem,max-content)_1fr] content-start gap-x-4 gap-y-2 text-sm',
                className,
            )}
        >
            {children}
        </dl>
    )
}

/** A label and its value; a value of nothing (null, false, '') shows a dash. */
export function KeyValue({label, children}: {label: ReactNode; children?: ReactNode}) {
    const empty = children == null || children === false || children === ''
    return (
        <>
            <dt className='pt-px text-xs leading-5 text-(--mz-text-dim)'>{label}</dt>
            <dd className='min-w-0 break-words'>
                {empty ? <span className='text-(--mz-text-muted)'>{en.common.none}</span> : children}
            </dd>
        </>
    )
}
