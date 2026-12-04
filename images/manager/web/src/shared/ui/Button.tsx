import {cn} from '@morze/ui'
import type {ComponentProps} from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid' | 'link'

type Look = {variant?: ButtonVariant; size?: 'sm'; icon?: boolean; className?: string}

/** The kit's button classes, for a link that looks like a button: `<Link className={buttonClass({...})}>`. */
export const buttonClass = ({variant = 'secondary', size, icon, className}: Look = {}) =>
    cn('k-btn', `k-btn--${variant}`, size && `k-btn--${size}`, icon && 'k-btn--icon', className)

type Props = Omit<ComponentProps<'button'>, 'className'> &
    Look & {
        /** A spinner in front, and clicks (a form's submit too) ignored while the request is out: still its variant. */
        loading?: boolean
    }

/**
 * The kit's button. One primary a screen; secondary for the rest, ghost where it sits among content, danger for what
 * removes. `icon`: square, for a lone icon, with an aria-label. Disabled reads neutral, never a faded colour.
 */
export function Button({
    variant,
    size,
    icon,
    loading,
    className,
    disabled,
    type = 'button',
    onClick,
    children,
    ...props
}: Props) {
    return (
        <button
            type={type}
            className={buttonClass({variant, size, icon, className})}
            disabled={disabled}
            aria-busy={loading || undefined}
            aria-disabled={loading || undefined}
            onClick={loading ? (e) => e.preventDefault() : onClick}
            {...props}
        >
            {loading && <span className='k-spin' />}
            {children}
        </button>
    )
}
