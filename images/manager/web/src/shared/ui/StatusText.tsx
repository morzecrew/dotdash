import {cn} from '@morze/ui'
import {CircleHelp, CircleX, Info, TriangleAlert, X, type LucideIcon} from 'lucide-react'
import type {ComponentProps, ReactNode} from 'react'

/** ok is the quiet default; the others are the exceptions colour is for. */
export type Tone = 'ok' | 'warn' | 'bad' | 'unknown' | 'info'

const ICON: Record<Exclude<Tone, 'ok'>, LucideIcon> = {
    warn: TriangleAlert,
    bad: CircleX,
    unknown: CircleHelp,
    info: Info,
}

type StatusProps = {
    tone?: Tone
    /** warn, bad, unknown, info: an icon in place of the dot; true for the tone's own, or a lucide icon. */
    icon?: boolean | LucideIcon
    /** ok: the one green dot of a screen's summary line ("All 6 paths through"). */
    dot?: boolean
    className?: string
    children: ReactNode
}

/**
 * A state in words. ok is plain text; warn, bad, unknown and info get their colour and a dot or an icon beside the
 * word: "412 ms", "not read yet". Never colour a value that is fine.
 */
export function StatusText({tone = 'ok', icon, dot, className, children}: StatusProps) {
    if (tone === 'ok') {
        if (!dot) return <span className={className}>{children}</span>
        return (
            <span className={cn('k-status', className)}>
                <span
                    aria-hidden
                    className='k-dot k-dot--ok'
                />
                {children}
            </span>
        )
    }
    const Icon = icon === true ? ICON[tone] : icon || null
    return (
        <span className={cn('k-status', `k-status--${tone}`, className)}>
            {Icon ? (
                <Icon className='k-icon' />
            ) : (
                <span
                    aria-hidden
                    className='k-dot'
                />
            )}
            {children}
        </span>
    )
}

type TagProps = ComponentProps<'span'> & {
    /** draft: a change in the draft (Added, Renamed · was x, Changed); bad: a destructive one (Revoking). */
    tone?: 'draft' | 'warn' | 'bad' | 'info' | 'ghost'
}

/** A short label beside a name: a kind ("Relay"), a draft state, a staged release. */
export function Tag({tone, className, ...props}: TagProps) {
    return (
        <span
            className={cn('k-tag', tone && `k-tag--${tone}`, className)}
            {...props}
        />
    )
}

type ChipProps = {
    active?: boolean
    icon?: LucideIcon
    /** Makes it a removable chip: a filter that is on, a machine watched. */
    onRemove?: () => void
    removeLabel?: string
    onClick?: () => void
    className?: string
    children: ReactNode
}

/** A filter or a picked item, round. Toggles with onClick, or goes with its × when onRemove is given. */
export function Chip({active, icon: Icon, onRemove, removeLabel, onClick, className, children}: ChipProps) {
    const body = (
        <>
            {Icon && <Icon className='k-icon k-icon--sm' />}
            {children}
        </>
    )
    const cls = cn('k-chip', active && 'is-active', className)
    if (!onRemove)
        return (
            <button
                type='button'
                className={cls}
                aria-pressed={onClick ? !!active : undefined}
                onClick={onClick}
            >
                {body}
            </button>
        )
    return (
        <span className={cls}>
            {body}
            <button
                type='button'
                className='k-chip__x'
                aria-label={removeLabel}
                onClick={onRemove}
            >
                <X className='k-icon k-icon--sm' />
            </button>
        </span>
    )
}
