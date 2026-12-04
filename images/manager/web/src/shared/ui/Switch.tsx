import {cn} from '@morze/ui'
import type {ComponentProps} from 'react'

type Props = Omit<ComponentProps<'button'>, 'onChange' | 'role' | 'type'> & {
    checked: boolean
    onCheckedChange: (checked: boolean) => void
}

/** On or off, at once or into a save bar: a button with the switch role, named by its row's label (htmlFor its id). */
export function Switch({checked, onCheckedChange, className, ...props}: Props) {
    return (
        <button
            type='button'
            role='switch'
            aria-checked={checked}
            className={cn('k-switch', className)}
            onClick={() => onCheckedChange(!checked)}
            {...props}
        />
    )
}
