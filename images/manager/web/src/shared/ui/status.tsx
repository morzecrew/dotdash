import {cn} from '@morze/ui'
import type {ReactNode} from 'react'

/** How a state reads at a glance: fine, worth a look, wrong, not known yet, or news. */
export type StatusTone = 'ok' | 'warn' | 'bad' | 'idle' | 'info'

const DOT: Record<StatusTone, string> = {
    ok: 'bg-(--mz-success) ring-3 ring-(--mz-success)/25',
    warn: 'bg-(--mz-warning) ring-3 ring-(--mz-warning)/25',
    bad: 'bg-(--mz-danger) ring-3 ring-(--mz-danger)/25',
    info: 'bg-(--mz-info) ring-3 ring-(--mz-info)/25',
    idle: 'bg-(--mz-text-muted)',
}

/** The text colour of each tone; idle is the page's own. */
export const STATUS_TEXT: Record<StatusTone, string> = {
    ok: 'text-(--mz-success-text)',
    warn: 'text-(--mz-warning-text)',
    bad: 'text-(--mz-danger-text)',
    info: 'text-(--mz-info-text)',
    idle: '',
}

/** An 8 px dot in a state's colour. Decoration: the words beside it carry the state. */
export function Dot({tone, className}: {tone: StatusTone; className?: string}) {
    return (
        <span
            aria-hidden
            className={cn('inline-block size-2 shrink-0 rounded-full', DOT[tone], className)}
        />
    )
}

/**
 * A state as a dot and its words, in place of a badge: "live", "3 of 3 up". The words keep the page's colour unless
 * `colored`, for a state that should stand out in a list of quiet ones.
 */
export function StatusText({
    tone,
    colored,
    className,
    children,
}: {
    tone: StatusTone
    colored?: boolean
    className?: string
    children: ReactNode
}) {
    return (
        <span className={cn('inline-flex min-w-0 items-center gap-2', colored && STATUS_TEXT[tone], className)}>
            <Dot tone={tone} />
            <span className='min-w-0 truncate'>{children}</span>
        </span>
    )
}
