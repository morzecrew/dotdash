import {DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Check as CheckIcon, ChevronDown, ChevronRight, Copy, Info, RotateCcw, ShieldCheck} from 'lucide-react'
import {Fragment, useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {machinesQuery} from '@/features/machines/api'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card} from '@/shared/ui/Card'
import {EmptyState, Quiet} from '@/shared/ui/EmptyState'
import {IssueRow, type IssueTone} from '@/shared/ui/IssueRow'
import {MachineTag} from '@/shared/ui/MachineTag'
import {MenuContent, MenuItem, MenuLabel} from '@/shared/ui/Menu'
import {PageHeader} from '@/shared/ui/PageHeader'
import {Tabs} from '@/shared/ui/Tabs'
import {Tip} from '@/shared/ui/Tip'
import {toast, ToastUndo} from '@/shared/ui/Toast'

import {checksQuery, dismissCheck, restoreCheck, sortChecks, type Check, type Until} from './api'
import {DiagnosticsDialog} from './DiagnosticsDialog'

const t = en.checks
const WEEK = 7 * 86400
const AREAS = ['documents', 'recovery', 'machines', 'manager'] as const
const UNTIL = ['change', 'release', 'week'] as const
const TONE: Record<string, IssueTone> = {fail: 'bad', warning: 'warn', unknown: 'unknown'}

type Tab = 'attention' | 'dismissed' | 'passing'

/** "11 December": a day a dismissal ends or began. */
const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'long'})

/**
 * One line of what needs you, then the issues worst first, what is set aside, and what passes, in tabs; with nothing
 * to look at and nothing set aside, a calm all-clear in their place.
 */
export function ChecksPage() {
    const checks = useSuspenseQuery(checksQuery).data
    const kinds = new Map((useQuery(machinesQuery).data ?? []).map((m) => [m.name, m.kind]))
    const {issues, dismissed, passing} = sortChecks(checks)
    const qc = useQueryClient()
    const keep = (data: Check[]) => qc.setQueryData(checksQuery.queryKey, data)
    const restore = useMutation({mutationFn: restoreCheck, onSuccess: keep, onError: notifyError})
    const dismiss = useMutation({
        mutationFn: (v: {check: Check; until: Until}) => dismissCheck(v.check.key, v.until),
        onSuccess: (data, {check, until}) => {
            keep(data)
            const back = day(Date.now() / 1000 + WEEK)
            toast({
                title: t.dismissed[until],
                description: until === 'week' ? t.comesBack.week(check.title, back) : t.comesBack[until](check.title),
                icon: CheckIcon,
                action: <ToastUndo onUndo={() => restore.mutate(check.key)} />,
            })
        },
        onError: notifyError,
    })
    const [tab, setTab] = useState<Tab>('attention')
    const newest = Math.max(0, ...checks.map((c) => c.at ?? 0))
    const clear = !issues.length && !dismissed.length
    const meta = (c: Check) => [t.areas[c.area], c.at != null && ago(c.at)].filter(Boolean).join(' · ')
    const tags = (c: Check) =>
        c.machines?.length
            ? c.machines.map((name) => (
                  <MachineTag
                      key={name}
                      name={name}
                      kind={kinds.get(name)}
                  />
              ))
            : undefined

    return (
        <div className='ck-page'>
            <PageHeader
                title={t.title}
                status={
                    <>
                        {clear ? (
                            t.allPassing(passing.length)
                        ) : (
                            <>
                                {issues.length ? <b>{t.needYou(issues.length)}</b> : t.clear}
                                <span className='k-sep'>·</span>
                                {t.passing(passing.length)}
                            </>
                        )}
                        {newest > 0 && (
                            <>
                                <span className='k-sep'>·</span>
                                {t.lastRound(ago(newest))}
                            </>
                        )}
                    </>
                }
                actions={<DiagnosticsDialog />}
            />
            {clear ? (
                <AllClear passing={passing} />
            ) : (
                <>
                    <Tabs
                        className='ck-tabs'
                        aria-label={t.title}
                        value={tab}
                        onChange={setTab}
                        tabs={[
                            {
                                value: 'attention',
                                label: t.tabs.attention,
                                count: issues.length,
                                warn: issues.some((c) => c.state !== 'unknown'),
                            },
                            {value: 'dismissed', label: t.tabs.dismissed, count: dismissed.length},
                            {value: 'passing', label: t.tabs.passing, count: passing.length},
                        ]}
                    />
                    <Card
                        role='tabpanel'
                        aria-label={t.tabs[tab]}
                    >
                        {tab === 'attention' &&
                            (issues.length ? (
                                <ul className='k-rows'>
                                    {issues.map((c) => (
                                        <IssueRow
                                            key={c.key}
                                            tone={TONE[c.state] ?? 'unknown'}
                                            toneLabel={t.tones[c.state] ?? c.state}
                                            title={c.title}
                                            meta={meta(c)}
                                            evidence={c.said}
                                            links={tags(c)}
                                            fix={c.fix && <Fix text={c.fix} />}
                                            actions={
                                                c.state === 'fail' ? (
                                                    <span className='ck-stays'>
                                                        <Info className='k-icon' />
                                                        {t.stays}
                                                    </span>
                                                ) : (
                                                    <DismissMenu
                                                        title={c.title}
                                                        busy={dismiss.isPending}
                                                        onDismiss={(until) => dismiss.mutate({check: c, until})}
                                                    />
                                                )
                                            }
                                        />
                                    ))}
                                </ul>
                            ) : (
                                <ClearState />
                            ))}
                        {tab === 'dismissed' &&
                            (dismissed.length ? (
                                <ul className='k-rows'>
                                    {dismissed.map((c) => (
                                        <IssueRow
                                            key={c.key}
                                            muted
                                            tone={TONE[c.state] ?? 'unknown'}
                                            toneLabel={t.dismissedTone(t.tones[c.state] ?? c.state)}
                                            title={c.title}
                                            meta={meta(c)}
                                            evidence={c.said}
                                            links={
                                                <>
                                                    {tags(c)}
                                                    <Tip
                                                        content={t.dismissedTip}
                                                        className='k-issue__meta'
                                                    >
                                                        {how(c)}
                                                    </Tip>
                                                </>
                                            }
                                            actions={
                                                <Button
                                                    variant='ghost'
                                                    size='sm'
                                                    aria-label={t.restoreLabel(c.title)}
                                                    disabled={restore.isPending}
                                                    onClick={() => restore.mutate(c.key)}
                                                >
                                                    <RotateCcw className='k-icon k-icon--sm' />
                                                    {t.restore}
                                                </Button>
                                            }
                                        />
                                    ))}
                                </ul>
                            ) : (
                                <Quiet>{t.noneDismissed}</Quiet>
                            ))}
                        {tab === 'passing' && <PassingList checks={passing} />}
                    </Card>
                </>
            )}
        </div>
    )
}

/** How long a check is set aside: "For a week, back on 11 December", "Until the next release · set aside on 2 December". */
function how(c: Check): string {
    const d = c.dismissed
    if (!d) return ''
    return d.until === 'week' ? t.dismissedHow.week(day(d.at + WEEK)) : t.dismissedHow[d.until](day(d.at))
}

/** One ghost button and a menu of how long: a dismissal is always a choice of when it comes back. */
function DismissMenu({title, busy, onDismiss}: {title: string; busy: boolean; onDismiss: (until: Until) => void}) {
    // The day a week from now, as the menu opens.
    const [back, setBack] = useState('')
    return (
        <DropdownMenu
            modal={false}
            onOpenChange={(open) => open && setBack(day(Date.now() / 1000 + WEEK))}
        >
            <DropdownMenuTrigger asChild>
                <Button
                    variant='ghost'
                    size='sm'
                    aria-label={t.dismissMenu(title)}
                    disabled={busy}
                >
                    {t.dismiss}
                    <ChevronDown className='k-icon k-icon--sm' />
                </Button>
            </DropdownMenuTrigger>
            <MenuContent
                className='w-66'
                aria-label={t.dismissMenu(title)}
            >
                <MenuLabel>{t.setAside}</MenuLabel>
                {UNTIL.map((until) => (
                    <MenuItem
                        key={until}
                        desc={until === 'week' ? t.untilHint.week(back) : t.untilHint[until]}
                        onSelect={() => onDismiss(until)}
                    >
                        {t.until[until]}
                    </MenuItem>
                ))}
            </MenuContent>
        </DropdownMenu>
    )
}

/** A fix as plain text, its backticked commands as inline code with a copy button each. */
function Fix({text}: {text: string}) {
    return (
        <>
            {text.split('`').map((part, i) =>
                i % 2 ? (
                    <code
                        key={i}
                        className='ck-cmd'
                    >
                        {part}
                        <button
                            type='button'
                            aria-label={t.copyCommand}
                            onClick={() =>
                                void navigator.clipboard
                                    .writeText(part)
                                    .then(() => toast({title: en.common.copied, icon: CheckIcon}))
                            }
                        >
                            <Copy className='k-icon k-icon--sm' />
                        </button>
                    </code>
                ) : (
                    part
                ),
            )}
        </>
    )
}

function ClearState() {
    return (
        <EmptyState
            className='ck-clear'
            icon={ShieldCheck}
            title={t.clear}
        >
            {t.clearText}
        </EmptyState>
    )
}

/** Nothing to look at and nothing set aside: the all-clear, and every check behind one disclosure. */
function AllClear({passing}: {passing: Check[]}) {
    const [open, setOpen] = useState(false)
    const Chevron = open ? ChevronDown : ChevronRight
    return (
        <Card>
            <ClearState />
            {passing.length > 0 && (
                <>
                    <button
                        type='button'
                        className='ck-disclose'
                        aria-expanded={open}
                        onClick={() => setOpen((v) => !v)}
                    >
                        <Chevron className='k-icon' />
                        {open ? t.hideAll(passing.length) : t.showAll(passing.length)}
                        <span className='ck-disclose__end'>
                            {AREAS.map((a) => [a, passing.filter((c) => c.area === a).length] as const)
                                .filter(([, n]) => n)
                                .map(([a, n]) => `${t.areasInline[a]} ${n}`)
                                .join(' · ')}
                        </span>
                    </button>
                    {open && (
                        <div className='ck-passing'>
                            <PassingList checks={passing} />
                        </div>
                    )}
                </>
            )}
        </Card>
    )
}

/** Every check that passes (or has nothing to judge), by area in the backend's order: plain rows, no green. */
function PassingList({checks}: {checks: Check[]}) {
    return (
        <>
            {AREAS.map((area) => {
                const rows = checks.filter((c) => c.area === area)
                if (!rows.length) return null
                return (
                    <Fragment key={area}>
                        <h2 className='ck-area'>
                            {t.areas[area]} <span>{rows.length}</span>
                        </h2>
                        {rows.map((c) => (
                            <div
                                key={c.key}
                                className='ck-passing-row'
                            >
                                <span>{c.title}</span>
                                <span
                                    className='ck-passing-row__said'
                                    title={c.said}
                                >
                                    {c.said}
                                </span>
                                <span className='ck-passing-row__at'>{c.at != null ? ago(c.at) : ''}</span>
                            </div>
                        ))}
                    </Fragment>
                )
            })}
        </>
    )
}
