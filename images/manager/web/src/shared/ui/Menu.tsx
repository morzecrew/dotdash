import {cn, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator} from '@morze/ui'
import type {LucideIcon} from 'lucide-react'
import type {ComponentProps, ReactNode} from 'react'

/**
 * The kit's menu on @morze/ui's DropdownMenu (its focus, keys and portal): `<DropdownMenu><DropdownMenuTrigger asChild>
 * …</DropdownMenuTrigger><MenuContent>…</MenuContent></DropdownMenu>`. Items in groups split by MenuSeparator, a
 * destructive one last, after its own separator.
 */
export function MenuContent({className, align = 'end', ...props}: ComponentProps<typeof DropdownMenuContent>) {
    return (
        <DropdownMenuContent
            align={align}
            className={cn('k-menu', className)}
            {...props}
        />
    )
}

type ItemProps = Omit<ComponentProps<typeof DropdownMenuItem>, 'variant'> & {
    icon?: LucideIcon
    /** A second line under the label: what the choice does. */
    desc?: ReactNode
    /** At the end, muted: a key, a current value, why it is off. */
    hint?: ReactNode
    danger?: boolean
}

export function MenuItem({icon: Icon, desc, hint, danger, className, children, ...props}: ItemProps) {
    return (
        <DropdownMenuItem
            className={cn('k-menu__item', danger && 'k-menu__item--danger', className)}
            {...props}
        >
            {Icon && <Icon className='k-icon' />}
            {desc ? (
                <span className='k-menu__text'>
                    <span>{children}</span>
                    <span className='k-menu__desc'>{desc}</span>
                </span>
            ) : (
                children
            )}
            {hint && <span className='k-menu__hint'>{hint}</span>}
        </DropdownMenuItem>
    )
}

export function MenuLabel({className, ...props}: ComponentProps<typeof DropdownMenuLabel>) {
    return (
        <DropdownMenuLabel
            className={cn('k-menu__label', className)}
            {...props}
        />
    )
}

export function MenuSeparator({className, ...props}: ComponentProps<typeof DropdownMenuSeparator>) {
    return (
        <DropdownMenuSeparator
            className={cn('k-menu__sep', className)}
            {...props}
        />
    )
}
