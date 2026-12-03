import {cn} from '@morze/ui'
import type {ReactNode} from 'react'

import {en} from '@/shared/i18n/en'

// Legacy: the 0.26 key-value API on the kit's classes, so the pages not yet redone keep compiling. Page agents move to
// KeyValueList.tsx, which shows only the facts it is given, and delete this file with its last import.

/** @deprecated KeyValueList.tsx's KeyValueList. */
export function KeyValueList({children, className}: {children: ReactNode; className?: string}) {
    return <dl className={cn('k-kv', className)}>{children}</dl>
}

/** @deprecated KeyValueList.tsx's KeyValueList: leave a default out rather than show a dash. */
export function KeyValue({label, children}: {label: ReactNode; children?: ReactNode}) {
    const empty = children == null || children === false || children === ''
    return (
        <>
            <dt>{label}</dt>
            <dd className='break-words'>{empty ? <span className='k-muted'>{en.common.none}</span> : children}</dd>
        </>
    )
}
