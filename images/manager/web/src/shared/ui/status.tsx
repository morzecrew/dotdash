import {cn} from '@morze/ui'
import type {ReactNode} from 'react'

import {StatusText as KitStatusText, type Tone} from './StatusText'

// Legacy: the 0.26 status API on the kit's classes, so the pages not yet redone keep compiling. Page agents move to
// StatusText.tsx (StatusText, tones ok · warn · bad · unknown · info) and delete this file with its last import.

/** @deprecated StatusText.tsx's Tone: idle is unknown. */
export type StatusTone = 'ok' | 'warn' | 'bad' | 'idle' | 'info'

const TONE: Record<StatusTone, Tone> = {ok: 'ok', warn: 'warn', bad: 'bad', idle: 'unknown', info: 'info'}

/** @deprecated The kit's tone classes: ok is plain text. */
export const STATUS_TEXT: Record<StatusTone, string> = {
    ok: '',
    warn: 'k-status--warn',
    bad: 'k-status--bad',
    info: 'k-status--info',
    idle: 'k-status--unknown',
}

/** @deprecated A kit dot in a tone's colour; ok's is the summary green. */
export function Dot({tone, className}: {tone: StatusTone; className?: string}) {
    return (
        <span
            aria-hidden
            className={cn('k-dot', tone === 'ok' ? 'k-dot--ok' : STATUS_TEXT[tone], className)}
        />
    )
}

/** @deprecated StatusText.tsx's StatusText: ok drops its dot, and every other tone is coloured. */
export function StatusText({
    tone,
    className,
    children,
}: {
    tone: StatusTone
    colored?: boolean
    className?: string
    children: ReactNode
}) {
    return (
        <KitStatusText
            tone={TONE[tone]}
            className={className}
        >
            {children}
        </KitStatusText>
    )
}
