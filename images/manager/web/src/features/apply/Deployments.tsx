import {cn} from '@morze/ui'
import {useQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    Check,
    ChevronDown,
    ChevronUp,
    CircleDashed,
    CircleX,
    Clock,
    Layers,
    LoaderCircle,
    RefreshCw,
    Send,
    TriangleAlert,
    Upload,
    type LucideIcon,
} from 'lucide-react'
import {useId, useState} from 'react'

import {machinesQuery} from '@/features/machines/api'
import {pollsEvery} from '@/features/machines/health'
import {SYNC_NOW} from '@/features/machines/Tickets'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {SectionHeader} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {Hint, Tip} from '@/shared/ui/Tip'
import {useNow} from '@/shared/useNow'

import {deploymentsQuery, type Deployment} from './api'
import {LINGER, rollout, type Row, type Step} from './rollout'
import {useRollout} from './Waves'

const t = en.deployments
type State = Deployment['machines'][number]['state']

const now = () => Date.now() / 1000
/** A deployment the log may still settle: a machine yet to take its document, or it went out within LINGER. */
const busy = (d?: Deployment) => !!d && (d.machines.some((m) => m.state === 'sent') || now() - d.at < LINGER)
/** A rollout's documents by why they went: its wave, or what Stop sent. */
const ofRollout = (d: Deployment) => (d.reason === 'stopped' ? t.keptAtStop : (d.reason ?? ''))

const what = (d: Deployment) =>
    d.cause === 'rollout' ? ofRollout(d) : d.revision != null ? t.revision(d.revision) : t.causes[d.cause].toLowerCase()

const STEP_ICON: Record<Step, LucideIcon> = {
    refused: CircleX,
    failed: TriangleAlert,
    waiting: Clock,
    updating: LoaderCircle,
    superseded: CircleDashed,
    applied: Check,
}
/** A refusal first, then who is still to fetch, then who installs its release, then who applied. */
const ORDER: Step[] = ['refused', 'failed', 'waiting', 'updating', 'superseded', 'applied']

/**
 * The latest deployment as each machine picks its document up, on top of Apply until every one has (and LINGER
 * after): read from the deployment log and the machines' rows, so it is there again after a reload or a visit
 * elsewhere. Once nothing waits it folds to its head, unless a machine refused.
 */
export function Rollout() {
    const id = useId()
    const [unfolded, setUnfolded] = useState<boolean | null>(null)
    const latest = useQuery({
        ...deploymentsQuery,
        refetchInterval: (query) => (busy(query.state.data?.[0]) ? 10_000 : 60_000),
    }).data?.[0]
    const machines = useQuery({...machinesQuery, refetchInterval: busy(latest) ? 10_000 : 60_000}).data ?? []
    // A wave of a rollout still going: its row above says which wave and when.
    const waves = useRollout()
    const ofWave = latest?.cause === 'rollout' && waves != null
    // Re-renders each second while it rolls out, so "sent 12 seconds ago" and each row's time count on.
    useNow(busy(latest))
    if (!latest) return null
    const r = rollout(latest, machines, now())
    if (!r.active) return null
    const polls = new Map(machines.map((m) => [m.name, pollsEvery(m)]))
    const waiting = r.of - r.done
    const applied = r.done - r.refused
    const open = waiting > 0 || (unfolded ?? r.refused > 0)
    const rows = [...r.rows].sort((a, b) => ORDER.indexOf(a.step) - ORDER.indexOf(b.step))
    const finished = Math.max(latest.at, ...r.rows.map((row) => row.at ?? 0))
    const Icon = waiting ? LoaderCircle : r.refused ? CircleX : Check
    return (
        <section
            className='k-card'
            aria-labelledby={id}
        >
            <div className={cn('k-card__head', waiting ? 'k-step--wait' : r.refused > 0 && 'k-step--bad')}>
                <span className='k-step__icon'>
                    <Icon className={cn('k-icon', waiting > 0 && 'k-icon--spin')} />
                </span>
                <h2
                    id={id}
                    className='k-section-title'
                >
                    {(waiting ? t.rollingOut : t.rolledOut)(ofWave ? t.theWave : what(latest))}
                </h2>
                <span className='k-section__meta'>
                    {waiting ? (
                        !ofWave && t.sent(ago(latest.at))
                    ) : (
                        <>
                            {r.refused ? t.appliedCount(applied) : t.applied(r.done, r.of)}
                            {r.refused > 0 && (
                                <>
                                    {' · '}
                                    <span className='k-deploys__bad'>{t.refusedCount(r.refused)}</span>
                                </>
                            )}
                            {' · '}
                            {t.finished(ago(finished))}
                        </>
                    )}
                </span>
                <div className='k-section__actions'>
                    {waiting ? (
                        <span className='k-rollout__count'>
                            <span className='k-row__fig'>{r.done}</span> {t.ofApplied(r.of)}
                        </span>
                    ) : (
                        <Button
                            variant='ghost'
                            size='sm'
                            aria-expanded={open}
                            onClick={() => setUnfolded(!open)}
                        >
                            {t.machines}
                            {open ? (
                                <ChevronUp className='k-icon k-icon--sm' />
                            ) : (
                                <ChevronDown className='k-icon k-icon--sm' />
                            )}
                        </Button>
                    )}
                </div>
            </div>
            {open && waiting > 0 && r.of >= 3 && (
                <div className='k-rollout__bar'>
                    <Hint content={t.bar(applied, r.refused, waiting)}>
                        <div
                            className='k-segbar'
                            role='img'
                            tabIndex={0}
                            aria-label={t.bar(applied, r.refused, waiting)}
                        >
                            {rows
                                .filter((row) => row.step !== 'failed')
                                .reverse()
                                .map((row) => (
                                    <span
                                        key={row.name}
                                        className={cn(
                                            'k-segbar__seg',
                                            row.step === 'refused' && 'k-segbar__seg--bad',
                                            (row.step === 'applied' || row.step === 'superseded') &&
                                                'k-segbar__seg--done',
                                        )}
                                    />
                                ))}
                        </div>
                    </Hint>
                </div>
            )}
            {open && (
                <div
                    className='k-rows k-rollout__rows'
                    aria-live='polite'
                >
                    {rows.map((row) => (
                        <RolloutRow
                            key={row.name}
                            row={row}
                            polls={polls.get(row.name) ?? ''}
                        />
                    ))}
                </div>
            )}
            {r.rows.some((row) => row.step === 'waiting') && (
                <div className='k-rollout__foot'>
                    <span className='k-hint'>{t.pickupNow}</span>
                    <Code
                        value={SYNC_NOW}
                        block
                    />
                </div>
            )}
        </section>
    )
}

function RolloutRow({row, polls}: {row: Row; polls: string}) {
    const s = t.steps
    const text = {
        applied: s.applied,
        refused: s.refused(row.why),
        waiting: s.waiting(polls),
        updating: s.updating(row.why ?? ''),
        superseded: s.superseded,
        failed: s.failed(row.why),
    }[row.step]
    const Icon = STEP_ICON[row.step]
    const bad = row.step === 'refused' || row.step === 'failed'
    return (
        <div className={cn('k-row', bad && 'k-step--bad', row.step === 'waiting' && 'k-step--wait')}>
            <span className='k-step__icon'>
                <Icon className={cn('k-icon', row.step === 'updating' && 'k-icon--spin')} />
            </span>
            <div className='k-row__main'>
                <span className='k-row__title'>
                    <MachineLink name={row.name} />
                    <span className='k-row__meta'>{en.forms.kinds[row.kind] ?? row.kind}</span>
                </span>
            </div>
            {/* One column at the row's end, as the card's head has its count: the step, then when. */}
            <span className='k-rollout__step'>
                {text}
                {row.at != null && (
                    <span className='k-rollout__time'>
                        {' · '}
                        {row.serial != null ? <Tip content={t.serial(row.serial)}>{ago(row.at)}</Tip> : ago(row.at)}
                    </span>
                )}
            </span>
        </div>
    )
}

function MachineLink({name, className}: {name: string; className?: string}) {
    return (
        <Link
            to='/machines/$name'
            params={{name}}
            className={className}
        >
            {name}
        </Link>
    )
}

const CAUSE_ICON: Record<Deployment['cause'], LucideIcon> = {
    publish: Send,
    renewal: RefreshCw,
    'auto-apply': Upload,
    rollout: Layers,
}
const STATES: State[] = ['applied', 'sent', 'superseded', 'refused', 'failed']
const BAD = new Set<State>(['refused', 'failed'])

/** "3 minutes ago" for the last hours, then "today 02:00", then "2 Dec, 16:40". */
function when(at: number) {
    if (now() - at < 3 * 3600) return ago(at)
    const date = new Date(at * 1000)
    const time = date.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})
    if (date.toDateString() === new Date().toDateString()) return t.today(time)
    return `${date.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})}, ${time}`
}

/** Each time documents went out, newest first: published is not applied, so each machine's part says which. */
export function Deployments() {
    const id = useId()
    const deployments = useQuery(deploymentsQuery).data ?? []
    const [all, setAll] = useState(false)
    if (!deployments.length) return null
    const older = deployments.length - 10
    return (
        <section aria-labelledby={id}>
            <SectionHeader
                id={id}
                title={t.title}
                meta={t.newest}
            />
            <div className='k-card'>
                <ol className='k-timeline k-deploys'>
                    {(all ? deployments : deployments.slice(0, 10)).map((d) => (
                        <DeploymentItem
                            key={`${d.at}-${d.cause}`}
                            deployment={d}
                        />
                    ))}
                </ol>
                {older > 0 && !all && (
                    <div className='k-card__foot'>
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={() => setAll(true)}
                        >
                            {t.older(older)}
                        </Button>
                    </div>
                )}
            </div>
        </section>
    )
}

function DeploymentItem({deployment: d}: {deployment: Deployment}) {
    const [open, setOpen] = useState(false)
    const count = (state: State) => d.machines.filter((m) => m.state === state).length
    const Icon = CAUSE_ICON[d.cause]
    const line =
        d.cause === 'renewal'
            ? t.renewalLine
            : d.cause === 'auto-apply'
              ? (d.reason ?? t.autoApplyLine)
              : d.cause === 'rollout'
                ? ofRollout(d)
                : d.revision != null
                  ? // A Publish that starts a rollout sends its first wave: "revision 49 · wave 1 of 3".
                    [t.revision(d.revision), d.reason].filter(Boolean).join(' · ')
                  : null
    return (
        <li className={cn('k-tl', STATES.some((s) => BAD.has(s) && count(s)) && 'k-tl--bad')}>
            <span className='k-tl__icon'>
                <Icon className='k-icon' />
            </span>
            <div className='k-tl__main'>
                <span className='k-tl__text'>
                    <strong>{t.causes[d.cause]}</strong>
                    {line && ` · ${line}`}
                </span>
                <span className='k-tl__meta'>
                    {STATES.filter((s) => count(s)).map((s) => (
                        <span
                            key={s}
                            className={BAD.has(s) ? 'k-deploys__bad' : undefined}
                        >
                            {count(s)} {t.states[s]}
                            {' · '}
                        </span>
                    ))}
                    <button
                        type='button'
                        className='k-disc'
                        aria-expanded={open}
                        onClick={() => setOpen(!open)}
                    >
                        {t.machineCount(d.machines.length)}
                        {open ? (
                            <ChevronUp className='k-icon k-icon--sm' />
                        ) : (
                            <ChevronDown className='k-icon k-icon--sm' />
                        )}
                    </button>
                </span>
                {open && (
                    <div className='k-deploys__sub'>
                        {d.machines.map((m) => (
                            <div
                                key={m.name}
                                className='k-deploys__row'
                            >
                                <MachineLink
                                    name={m.name}
                                    className='k-strong'
                                />
                                <span className={BAD.has(m.state) ? 'k-deploys__bad' : 'k-muted'}>
                                    {t.states[m.state]}{' '}
                                    {m.at != null &&
                                        (m.serial != null ? (
                                            <Tip content={t.serial(m.serial)}>{ago(m.at)}</Tip>
                                        ) : (
                                            ago(m.at)
                                        ))}
                                    {m.why && `: ${m.why}`}
                                </span>
                                {!!m.changes?.length && (
                                    <span className='k-deploys__lines'>
                                        {m.changes.map((change) => (
                                            <span key={change}>{change}</span>
                                        ))}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
            <span className='k-tl__time'>{when(d.at)}</span>
        </li>
    )
}
