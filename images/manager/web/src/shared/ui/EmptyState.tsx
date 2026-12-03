import {cn} from '@morze/ui'
import type {LucideIcon} from 'lucide-react'
import type {ComponentProps, ReactNode} from 'react'

type Props = {
    icon?: LucideIcon
    title: ReactNode
    /** A line under the title: what it would show, or why it is empty. */
    children?: ReactNode
    actions?: ReactNode
    className?: string
}

/** Nothing here yet, or nothing wrong: a neutral icon, a title, a line and maybe one action, in place of a list. */
export function EmptyState({icon: Icon, title, children, actions, className}: Props) {
    return (
        <div className={cn('k-empty', className)}>
            {Icon && (
                <span className='k-empty__icon'>
                    <Icon className='k-icon' />
                </span>
            )}
            <h3 className='k-empty__title'>{title}</h3>
            {children && <p className='k-empty__text'>{children}</p>}
            {actions && <div className='k-empty__actions'>{actions}</div>}
        </div>
    )
}

/** When all is done, one muted line in place of a card of green checks: "Ready to publish · 3 checks passed". */
export function Quiet({icon: Icon, children, className}: {icon?: LucideIcon; children: ReactNode; className?: string}) {
    return (
        <div className={cn('k-quiet', className)}>
            {Icon && <Icon className='k-icon k-icon--sm' />}
            {children}
        </div>
    )
}

/** A bar holding a line's place while it loads; size it with Tailwind (`w-24 h-5`). 12 px tall by default. */
export function Skeleton({className, ...props}: ComponentProps<'span'>) {
    return (
        <span
            aria-hidden
            className={cn('k-skel', className)}
            {...props}
        />
    )
}
