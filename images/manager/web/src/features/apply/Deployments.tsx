import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
    InfoTip,
    Spinner,
} from '@morze/ui'
import {useQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleX} from 'lucide-react'
import type {ReactNode} from 'react'

import {machinesQuery} from '@/features/machines/api'
import {pollsEvery} from '@/features/machines/health'
import {Command, SYNC_NOW} from '@/features/machines/Tickets'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Dot, STATUS_TEXT, type StatusTone} from '@/shared/ui/status'

import {deploymentsQuery, type Deployment} from './api'
import {LINGER, rollout, type Row, type Step} from './rollout'

const t = en.deployments
type State = Deployment['machines'][number]['state']

const TONE: Record<State, StatusTone> = {
    sent: 'info',
    applied: 'ok',
    superseded: 'idle',
    refused: 'bad',
    failed: 'bad',
}

const now = () => Date.now() / 1000
/** A deployment the log may still settle: a machine yet to take its document, or it went out within LINGER. */
const busy = (d?: Deployment) => !!d && (d.machines.some((m) => m.state === 'sent') || now() - d.at < LINGER)
const what = (d: Deployment) => (d.revision != null ? t.revision(d.revision) : t.causes[d.cause].toLowerCase())

/**
 * The latest deployment as each machine picks its document up, on top of Apply until every one has (and LINGER
 * after): read from the deployment log and the machines' rows, so it is there again after a reload or a visit
 * elsewhere.
 */
export function Rollout() {
    const latest = useQuery({
        ...deploymentsQuery,
        refetchInterval: (query) => (busy(query.state.data?.[0]) ? 10_000 : 60_000),
    }).data?.[0]
    const machines = useQuery({...machinesQuery, refetchInterval: busy(latest) ? 10_000 : 60_000}).data ?? []
    if (!latest) return null
    const r = rollout(latest, machines, now())
    if (!r.active) return null
    const polls = new Map(machines.map((m) => [m.name, pollsEvery(m)]))
    const waiting = r.of - r.done
    const share = (n: number) => `${r.of ? (100 * n) / r.of : 0}%`
    return (
        <Card
            role='region'
            aria-labelledby='rollout'
        >
            <CardHeader>
                <CardTitle
                    id='rollout'
                    role='heading'
                    aria-level={2}
                    className='flex flex-wrap items-baseline gap-x-3 gap-y-1'
                >
                    {waiting ? t.rollingOut(what(latest)) : t.rolledOut(what(latest))}
                    <span className='text-xs font-normal text-(--mz-text-dim)'>{t.sent(ago(latest.at))}</span>
                    <InfoTip
                        size='sm'
                        about={t.rollingOut(what(latest))}
                    >
                        {t.rollingHint}
                    </InfoTip>
                    {r.of > 0 && (
                        <span className='ml-auto text-sm font-medium tabular-nums'>{t.pickedUp(r.done, r.of)}</span>
                    )}
                </CardTitle>
            </CardHeader>
            <CardContent className='flex flex-col gap-4'>
                {r.of > 0 && (
                    <div
                        role='img'
                        aria-label={t.bar(r.done - r.refused, r.refused, waiting)}
                        className='flex h-1.5 overflow-hidden rounded-full bg-(--mz-well)'
                    >
                        <span
                            className='bg-(--mz-success)'
                            style={{width: share(r.done - r.refused)}}
                        />
                        <span
                            className='bg-(--mz-danger)'
                            style={{width: share(r.refused)}}
                        />
                    </div>
                )}
                <ul
                    aria-live='polite'
                    className='flex flex-col divide-y divide-(--mz-border) text-sm'
                >
                    {r.rows.map((row) => (
                        <RolloutRow
                            key={row.name}
                            row={row}
                            polls={polls.get(row.name) ?? ''}
                        />
                    ))}
                </ul>
                {waiting > 0 && (
                    <div className='flex flex-col gap-1.5'>
                        <span className='text-xs text-(--mz-text-dim)'>{t.pickupNow}</span>
                        <Command text={SYNC_NOW} />
                    </div>
                )}
            </CardContent>
        </Card>
    )
}

const ICON: Record<Step, ReactNode> = {
    applied: <CircleCheck className='size-4 shrink-0 text-(--mz-success-text)' />,
    refused: <CircleX className='size-4 shrink-0 text-(--mz-danger-text)' />,
    waiting: <Spinner label={null} />,
    superseded: <CircleDashed className='size-4 shrink-0 text-(--mz-text-muted)' />,
    failed: <CircleAlert className='size-4 shrink-0 text-(--mz-danger-text)' />,
}

function RolloutRow({row, polls}: {row: Row; polls: string}) {
    const s = t.steps
    const text = {
        applied: s.applied,
        refused: s.refused(row.why),
        waiting: s.waiting(polls),
        superseded: s.superseded,
        failed: s.failed(row.why),
    }[row.step]
    return (
        <li className='flex flex-wrap items-center gap-x-3 gap-y-1 py-2'>
            {ICON[row.step]}
            <MachineLink name={row.name} />
            <span
                className={
                    row.step === 'refused' || row.step === 'failed'
                        ? STATUS_TEXT.bad
                        : row.step === 'applied'
                          ? STATUS_TEXT.ok
                          : 'text-(--mz-text-dim)'
                }
            >
                {text}
            </span>
            <span className='ml-auto text-xs text-(--mz-text-dim)'>
                {[row.serial != null && t.serial(row.serial), row.at != null && ago(row.at)]
                    .filter(Boolean)
                    .join(' · ')}
            </span>
        </li>
    )
}

function MachineLink({name}: {name: string}) {
    return (
        <Link
            to='/machines/$name'
            params={{name}}
            className='font-medium hover:text-(--mz-primary-text)'
        >
            {name}
        </Link>
    )
}

/** Each time documents went out, newest first: published is not applied, so each machine's part says which. */
export function Deployments() {
    const deployments = useQuery(deploymentsQuery).data ?? []
    if (!deployments.length) return null
    return (
        <section
            aria-labelledby='deployments'
            className='flex flex-col gap-2'
        >
            <h2
                id='deployments'
                className='flex items-center gap-2 text-base font-semibold'
            >
                {t.title}
                <InfoTip
                    size='sm'
                    about={t.title}
                >
                    {t.description}
                </InfoTip>
            </h2>
            <ol className='flex flex-col'>
                {deployments.map((d, i) => (
                    <DeploymentRow
                        key={`${d.at}-${d.cause}`}
                        deployment={d}
                        last={i === deployments.length - 1}
                    />
                ))}
            </ol>
        </section>
    )
}

function DeploymentRow({deployment: d, last}: {deployment: Deployment; last: boolean}) {
    const count = (state: State) => d.machines.filter((m) => m.state === state).length
    const states = (['applied', 'sent', 'superseded', 'refused', 'failed'] as const).filter((s) => count(s))
    const worst = count('refused') || count('failed') ? 'bad' : count('sent') ? 'info' : 'ok'
    return (
        <li className='relative flex gap-3'>
            {/* The timeline: a dot per deployment, its colour the worst of what became of it. */}
            <span
                aria-hidden
                className='flex w-3 shrink-0 flex-col items-center pt-3.5'
            >
                <Dot tone={worst} />
                {!last && <span className='mt-1 w-px flex-1 bg-(--mz-border)' />}
            </span>
            <Collapsible className='min-w-0 flex-1 pb-1'>
                <CollapsibleTrigger className='group flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md px-2 py-2 text-left text-sm hover:bg-(--mz-row-hover)'>
                    <ChevronRight className='size-3.5 self-center text-(--mz-text-dim) transition-transform group-data-[state=open]:rotate-90' />
                    <span className='font-medium'>{t.causes[d.cause]}</span>
                    <span className='text-xs text-(--mz-text-dim)'>
                        {[d.revision != null && t.revision(d.revision), ago(d.at)].filter(Boolean).join(' · ')}
                    </span>
                    <span className='ml-auto flex flex-wrap gap-x-3 text-xs'>
                        {states.map((s) => (
                            <span
                                key={s}
                                className={STATUS_TEXT[TONE[s]] || 'text-(--mz-text-dim)'}
                            >
                                {count(s)} {t.states[s]}
                            </span>
                        ))}
                    </span>
                </CollapsibleTrigger>
                <CollapsibleContent>
                    <ul className='flex flex-col gap-2 py-2 pl-8'>
                        {d.machines.map((m) => (
                            <li
                                key={m.name}
                                className='flex flex-col gap-1 text-sm'
                            >
                                <div className='flex flex-wrap items-baseline gap-x-3 gap-y-1'>
                                    <MachineLink name={m.name} />
                                    <span className={STATUS_TEXT[TONE[m.state]] || 'text-(--mz-text-dim)'}>
                                        {t.states[m.state]}
                                    </span>
                                    <span className='text-xs text-(--mz-text-dim)'>
                                        {[m.serial != null && t.serial(m.serial), m.at != null && ago(m.at)]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </span>
                                    {m.why && <span className='text-xs text-(--mz-warning-text)'>{m.why}</span>}
                                </div>
                                {!!m.changes?.length && (
                                    <ul className='font-mono text-xs text-(--mz-text-dim)'>
                                        {m.changes.map((line) => (
                                            <li key={line}>{line}</li>
                                        ))}
                                    </ul>
                                )}
                            </li>
                        ))}
                    </ul>
                </CollapsibleContent>
            </Collapsible>
        </li>
    )
}
