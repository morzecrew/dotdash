import {cn} from '@morze/ui'
import {Fragment, type ReactNode} from 'react'

export type KeyValue = {label: string; value: ReactNode}

/**
 * Facts as label and value, only those given: the caller leaves out every default, so `false`, null and undefined
 * entries drop (`[spare && {label: 'Spare', value: …}]`). Nothing left, nothing drawn: leave the section out too.
 */
export function KeyValueList({items, className}: {items: (KeyValue | false | null | undefined)[]; className?: string}) {
    const shown = items.filter((item): item is KeyValue => !!item)
    if (!shown.length) return null
    return (
        <dl className={cn('k-kv', className)}>
            {shown.map(({label, value}) => (
                <Fragment key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                </Fragment>
            ))}
        </dl>
    )
}
