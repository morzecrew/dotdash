import {Badge, Tooltip, TooltipContent, TooltipTrigger, type Tone} from '@morze/ui'
import {CircleAlert, CircleCheck, CircleDashed, Clock} from 'lucide-react'
import type {ReactNode} from 'react'

import {ago} from '@/shared/format'

import {en} from '@/shared/i18n/en'

import type {Machine} from './api'
import {CERT_WARN, documentLine, healthWord, pathTone, verdict, type Verdict} from './health'

const t = en.machines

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

/** The text colour of each tone, for words that carry one without a badge. */
export const TEXT: Partial<Record<Tone, string>> = {
    success: 'text-(--mz-success-text)',
    warning: 'text-(--mz-warning-text)',
    danger: 'text-(--mz-danger-text)',
    info: 'text-(--mz-info-text)',
}

/** Something with more to say on hover or focus: the kit's tooltip, on a span that takes focus. */
export function Hint({hint, children, className}: {hint: ReactNode; children: ReactNode; className?: string}) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <span
                    tabIndex={0}
                    className={className}
                >
                    {children}
                </span>
            </TooltipTrigger>
            <TooltipContent className='max-w-80'>{hint}</TooltipContent>
        </Tooltip>
    )
}

const DOC: Record<Machine['document_state'], {tone: Tone; icon: typeof Clock}> = {
    ok: {tone: 'success', icon: CircleCheck},
    pending: {tone: 'warning', icon: Clock},
    bad: {tone: 'danger', icon: CircleAlert},
}

/** What it did with its newest document and when; the serial and the service's own word behind a tooltip. */
export function DocumentStatus({machine: m, short}: {machine: Machine; short?: boolean}) {
    const {tone, icon: Icon} = m.serial ? DOC[m.document_state] : {tone: undefined, icon: CircleDashed}
    return (
        <Hint
            hint={m.serial ? `${t.doc.serial(m.serial)}: ${m.document}` : m.document}
            className={`inline-flex max-w-48 items-center gap-1.5 text-xs ${tone ? TEXT[tone] : 'text-(--mz-text-dim)'}`}
        >
            <Icon
                aria-hidden
                className='size-3.5 shrink-0'
            />
            <span className='truncate'>{documentLine(m, undefined, short)}</span>
        </Hint>
    )
}

/**
 * Its fleet row's short word, with BURNT or the paths its canaries took off beside it, and a chip per pool it is
 * burnt for; with seen, how long ago it wrote that row beneath, which is when the word is from.
 */
export function HealthWord({machine: m, seen}: {machine: Machine; seen?: boolean}) {
    const {text, tone} = healthWord(m)
    const off = Object.entries(m.paths ?? {}).filter(([, state]) => state !== 'ok')
    return (
        <span className='flex flex-col gap-0.5 text-xs whitespace-nowrap'>
            <span className='flex items-center gap-1.5'>
                <span className={tone ? TEXT[tone] : undefined}>{text}</span>
                {m.burnt ? (
                    <span className='font-medium text-(--mz-danger-text)'>{t.burnt}</span>
                ) : (
                    off.length > 0 && (
                        <span className={TEXT[off.some(([, state]) => state === 'off') ? 'danger' : 'warning']}>
                            · {off.map(([path, state]) => `${path} ${state}`).join(', ')}
                        </span>
                    )
                )}
                <BurntFor machine={m} />
            </span>
            {seen && (m.seen_at || m.seen) && (
                <span className='text-(--mz-text-dim)'>
                    {t.seen(m.seen_at ? ago(m.seen_at, undefined, true) : (m.seen ?? ''))}
                </span>
            )}
        </span>
    )
}

export function CertDays({days}: {days?: number | null}) {
    if (days == null) return <span className='text-(--mz-text-muted)'>{t.none}</span>
    const tone = days < 7 ? 'danger' : days < CERT_WARN ? 'warning' : null
    return tone ? (
        <Badge
            variant='soft'
            tone={tone}
        >
            {t.days(days)}
        </Badge>
    ) : (
        <span>{t.days(days)}</span>
    )
}

/**
 * Short words as small chips, in one font: transports, entries, CDNs. With max, the first word of each alone (no
 * port), the first max of them and a count, the whole list on hover: one line in a table.
 */
export function Chips({items, max, tone}: {items: string[]; max?: number; tone?: (item: string) => Tone}) {
    if (!items.length) return <span className='text-(--mz-text-muted)'>{t.none}</span>
    const words = max ? items.map((item) => item.split(' ')[0] ?? item) : items
    const shown = max ? words.slice(0, max) : words
    const more = words.length - shown.length
    const chips = (
        <span className={`flex gap-1 ${max ? 'flex-nowrap' : 'flex-wrap'}`}>
            {[...shown, ...(more ? [`+${more}`] : [])].map((word, i) => (
                <span
                    key={`${word}-${i}`}
                    className={`rounded-sm bg-(--mz-well) px-1.5 py-px font-mono text-[11px] leading-4 whitespace-nowrap ${
                        (tone && TEXT[tone(items[i] ?? word)]) || 'text-(--mz-text-dim)'
                    }`}
                >
                    {word}
                </span>
            ))}
        </span>
    )
    return max ? <Hint hint={items.join(', ')}>{chips}</Hint> : chips
}

/** A chip per pool whose canaries find the relay burnt, while it isn't for every canary. */
export function BurntFor({machine}: {machine: Machine}) {
    return machine.relay?.burnt_for?.map((pool) => (
        <Badge
            key={pool}
            variant='soft'
            tone='danger'
        >
            {t.burntFor(pool)}
        </Badge>
    ))
}

/** The canaries' word per path, as chips (`reality ok`, `xhttp off`), BURNT, or burnt for some pools, before them all. */
export function PathChips({machine}: {machine: Machine}) {
    const paths = Object.entries(machine.paths ?? {})
    return (
        <span className='flex flex-wrap gap-1'>
            {machine.burnt && (
                <Badge
                    variant='solid'
                    tone='danger'
                >
                    {t.burnt}
                </Badge>
            )}
            <BurntFor machine={machine} />
            {paths.map(([path, state]) => (
                <Badge
                    key={path}
                    variant='soft'
                    tone={pathTone(state)}
                    className='font-mono text-[11px]'
                >
                    {path} {state}
                </Badge>
            ))}
        </span>
    )
}

const LINK_TONE: Record<string, Tone> = {live: 'success', down: 'danger', refused: 'danger', starting: 'info'}
export const linkTone = (state: string): Tone | undefined => LINK_TONE[state]

/** Label and value pairs, read: a machine's page is made of them. */
export function Fields({children, wide}: {children: ReactNode; wide?: boolean}) {
    return (
        <dl
            className={`grid grid-cols-[9.5rem_1fr] content-start gap-x-4 gap-y-2.5 text-sm ${wide ? 'lg:grid-cols-[9.5rem_1fr_9.5rem_1fr] lg:gap-x-8' : ''}`}
        >
            {children}
        </dl>
    )
}

/** A label and its value; a value of nothing (null, false, '') shows a dash. */
export function Row({label, children}: {label: string; children?: ReactNode}) {
    const empty = children == null || children === false || children === ''
    return (
        <>
            <dt className='text-(--mz-text-dim)'>{label}</dt>
            <dd className='min-w-0 break-words'>
                {empty ? <span className='text-(--mz-text-muted)'>{t.none}</span> : children}
            </dd>
        </>
    )
}
