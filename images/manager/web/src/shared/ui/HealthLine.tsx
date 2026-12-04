import {cn} from '@morze/ui'
import type {LucideIcon} from 'lucide-react'
import {Fragment, type ReactNode} from 'react'

type Props = {
    icon: LucideIcon
    /** warn: amber, something to look at; bad: red, something broken. Healthy is grey. */
    tone?: 'warn' | 'bad'
    /** The page's h1: "All quiet", "2 things need you", "Set up the network". */
    title: ReactNode
    /** The facts under it, joined by middots: "14 paths through", "read 1 min ago". Falsy parts drop. */
    parts?: ReactNode[]
    /** At its end: the one way in ("Open Checks"). */
    actions?: ReactNode
}

/** A page's state in one line, in place of a page header: an icon, the state as the title, and its facts. */
export function HealthLine({icon: Icon, tone, title, parts = [], actions}: Props) {
    const shown = parts.filter(Boolean)
    return (
        <div className={cn('k-health', tone === 'warn' && 'k-health--alert', tone === 'bad' && 'k-health--bad')}>
            <span className='k-health__icon'>
                <Icon className='k-icon' />
            </span>
            <div className='k-health__body'>
                <h1 className='k-health__title'>{title}</h1>
                {shown.length > 0 && (
                    <p className='k-health__sub'>
                        {shown.map((part, i) => (
                            <Fragment key={i}>
                                {i > 0 && <span className='k-sep'>·</span>}
                                <span>{part}</span>
                            </Fragment>
                        ))}
                    </p>
                )}
            </div>
            {actions}
        </div>
    )
}
