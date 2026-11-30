import {Badge, type Tone} from '@morze/ui'

import {en} from '@/shared/i18n/en'

import type {Machine} from './api'
import {CERT_WARN, pathTone, verdict, type Verdict} from './health'

const DOT: Record<Verdict, string> = {
    ok: 'bg-(--mz-success) ring-3 ring-(--mz-success)/25',
    warn: 'bg-(--mz-warning) ring-3 ring-(--mz-warning)/25',
    bad: 'bg-(--mz-danger) ring-3 ring-(--mz-danger)/25',
    idle: 'bg-(--mz-text-muted)',
}

export function StatusDot({machine}: {machine: Machine}) {
    return (
        <span
            aria-hidden
            className={`inline-block size-2 shrink-0 rounded-full ${DOT[verdict(machine)]}`}
        />
    )
}

const DOC_TONE: Record<Machine['document_state'], Tone> = {ok: 'success', pending: 'warning', bad: 'danger'}

export function DocumentBadge({machine}: {machine: Machine}) {
    return (
        <Badge
            variant='soft'
            tone={DOC_TONE[machine.document_state]}
            className='max-w-72 truncate'
            title={machine.document}
        >
            {machine.document}
        </Badge>
    )
}

export function CertDays({days}: {days?: number | null}) {
    if (days == null) return <span className='text-(--mz-text-muted)'>{en.machines.none}</span>
    const tone = days < 7 ? 'danger' : days < CERT_WARN ? 'warning' : null
    return tone ? (
        <Badge
            variant='soft'
            tone={tone}
        >
            {en.machines.days(days)}
        </Badge>
    ) : (
        <span>{en.machines.days(days)}</span>
    )
}

/** The canaries' word per path, as chips (`reality ok`, `xhttp off`), BURNT before them all. */
export function PathChips({machine}: {machine: Machine}) {
    const paths = Object.entries(machine.paths ?? {})
    if (!machine.burnt && paths.length === 0)
        return machine.watches ? (
            <span className='text-xs text-(--mz-text-dim)'>
                {en.machines.fields.watches.toLowerCase()} {machine.watches}
            </span>
        ) : (
            <span className='text-(--mz-text-muted)'>{en.machines.none}</span>
        )
    return (
        <span className='flex max-w-80 min-w-48 flex-wrap gap-1'>
            {machine.burnt && (
                <Badge
                    variant='solid'
                    tone='danger'
                >
                    {en.machines.burnt}
                </Badge>
            )}
            {paths.map(([path, state]) => (
                <Badge
                    key={path}
                    variant='soft'
                    tone={pathTone(state)}
                    className='font-mono'
                >
                    {path} {state}
                </Badge>
            ))}
        </span>
    )
}
