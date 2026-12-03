import {
    Button,
    cn,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    InfoTip,
    PageHeader,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {ChevronDown, CircleHelp, CircleX, Download, FileText, TriangleAlert} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {download} from '@/features/backups/BackupsSettings'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Dot, STATUS_TEXT} from '@/shared/ui/status'

import {checksQuery, diagnosticsQuery, dismissCheck, restoreCheck, sortChecks, type Check, type Until} from './api'

const t = en.checks
const WEEK = 7 * 86400

const ICON = {
    fail: {Icon: CircleX, className: STATUS_TEXT.bad},
    warning: {Icon: TriangleAlert, className: STATUS_TEXT.warn},
    unknown: {Icon: CircleHelp, className: 'text-(--mz-text-dim)'},
} as const

/** What wants looking at, worst first; what was set aside, to restore; and how many pass. */
export function ChecksPage() {
    const checks = useSuspenseQuery(checksQuery).data
    const {issues, dismissed, passing} = sortChecks(checks)
    const qc = useQueryClient()
    const done = {onSuccess: (data: Check[]) => qc.setQueryData(checksQuery.queryKey, data), onError: notifyError}
    const dismiss = useMutation({mutationFn: (v: {key: string; until: Until}) => dismissCheck(v.key, v.until), ...done})
    const restore = useMutation({mutationFn: restoreCheck, ...done})
    const [showPassing, setShowPassing] = useState(false)
    const [showDismissed, setShowDismissed] = useState(false)
    const passingId = useId()
    const dismissedId = useId()
    const count = (state: Check['state']) => issues.filter((c) => c.state === state).length
    return (
        <div className='flex max-w-5xl flex-col gap-4'>
            <PageHeader
                as='h1'
                title={t.title}
                description={t.description}
                actions={<DiagnosticsButton />}
            />
            <div className='flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-(--mz-border) bg-(--mz-surface) px-4.5 py-3.5'>
                {(['fail', 'warning', 'unknown'] as const).map((state, i) => (
                    <span
                        key={state}
                        className='flex items-center gap-5'
                    >
                        {i > 0 && (
                            <span
                                aria-hidden
                                className='h-5.5 w-px bg-(--mz-border)'
                            />
                        )}
                        <span className='flex items-baseline gap-1.5'>
                            <span
                                className={cn(
                                    'text-[22px] font-bold tabular-nums',
                                    state === 'fail' && count(state) > 0 && STATUS_TEXT.bad,
                                    state === 'warning' && count(state) > 0 && STATUS_TEXT.warn,
                                )}
                            >
                                {count(state)}
                            </span>
                            <span className='text-(--mz-text-dim)'>{t.counts[state]}</span>
                        </span>
                    </span>
                ))}
                <span className='flex-1' />
                {passing.length > 0 && (
                    <Button
                        variant='ghost'
                        size='sm'
                        aria-expanded={showPassing}
                        aria-controls={passingId}
                        onClick={() => setShowPassing((v) => !v)}
                    >
                        {t.passing(passing.length)}
                        <ChevronDown className={cn('transition-transform', showPassing && 'rotate-180')} />
                    </Button>
                )}
            </div>
            {showPassing && (
                <ul
                    id={passingId}
                    aria-label={t.passing(passing.length)}
                    className='grid gap-x-4.5 gap-y-2 rounded-xl border border-(--mz-border) bg-(--mz-bg-2) px-4.5 py-3.5 text-sm text-(--mz-text-dim) sm:grid-cols-2 lg:grid-cols-3'
                >
                    {passing.map((c) => (
                        <li
                            key={c.key}
                            className='flex min-w-0 items-center gap-2'
                        >
                            <Dot tone={c.state === 'pass' ? 'ok' : 'idle'} />
                            <span className='truncate'>{c.title}</span>
                        </li>
                    ))}
                </ul>
            )}
            {issues.length ? (
                <ul
                    aria-label={t.title}
                    className='flex flex-col divide-y divide-(--mz-border) rounded-xl border border-(--mz-border) bg-(--mz-surface)'
                >
                    {issues.map((c) => (
                        <Issue
                            key={c.key}
                            check={c}
                            busy={dismiss.isPending}
                            onDismiss={(until) => dismiss.mutate({key: c.key, until})}
                        />
                    ))}
                </ul>
            ) : (
                <p className='rounded-xl border border-(--mz-border) bg-(--mz-surface) p-8 text-center text-(--mz-text-dim)'>
                    {t.clear}
                </p>
            )}
            {dismissed.length > 0 && (
                <div className='flex flex-col gap-2'>
                    <Button
                        variant='ghost'
                        size='sm'
                        className='self-start'
                        aria-expanded={showDismissed}
                        aria-controls={dismissedId}
                        onClick={() => setShowDismissed((v) => !v)}
                    >
                        {t.dismissed(dismissed.length)}
                        <ChevronDown className={cn('transition-transform', showDismissed && 'rotate-180')} />
                    </Button>
                    {showDismissed && (
                        <ul
                            id={dismissedId}
                            aria-label={t.dismissed(dismissed.length)}
                            className='flex flex-col divide-y divide-(--mz-border) rounded-xl border border-(--mz-border) bg-(--mz-bg-2)'
                        >
                            {dismissed.map((c) => (
                                <li
                                    key={c.key}
                                    className='flex flex-wrap items-center gap-x-3 gap-y-1 px-4.5 py-3'
                                >
                                    <span className='min-w-0 flex-1'>
                                        <span className='font-medium'>{c.title}</span>{' '}
                                        <span className='text-sm text-(--mz-text-dim)'>{how(c)}</span>
                                    </span>
                                    <Button
                                        variant='secondary'
                                        size='sm'
                                        disabled={restore.isPending}
                                        onClick={() => restore.mutate(c.key)}
                                    >
                                        {t.restore}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    )
}

function how(c: Check): string {
    const d = c.dismissed
    if (!d) return ''
    if (d.until !== 'week') return t.dismissedHow[d.until]
    const back = new Date((d.at + WEEK) * 1000).toLocaleDateString(undefined, {day: 'numeric', month: 'long'})
    return t.dismissedHow.week(back)
}

/** One failing, warning or unknown check: what it found, the machines it names, how to fix it, and Dismiss. */
function Issue({check: c, busy, onDismiss}: {check: Check; busy: boolean; onDismiss: (until: Until) => void}) {
    const {Icon, className} = ICON[c.state as keyof typeof ICON]
    return (
        <li className='flex gap-3.5 px-4.5 py-4'>
            <Icon
                role='img'
                aria-label={t.counts[c.state as keyof typeof ICON]}
                className={cn('mt-0.5 size-5 shrink-0', className)}
            />
            <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
                <div className='flex flex-wrap items-baseline gap-x-2.5 gap-y-1'>
                    <h2 className='text-[15px] font-semibold'>{c.title}</h2>
                    <span className='text-xs text-(--mz-text-muted)'>
                        {t.areas[c.area]}
                        {c.at != null && ` · ${ago(c.at)}`}
                    </span>
                </div>
                <p className='text-sm text-(--mz-text-dim)'>{c.said}</p>
                {(!!c.machines?.length || c.fix) && (
                    <div className='flex flex-wrap items-baseline gap-x-3.5 gap-y-1 text-sm'>
                        {c.machines?.map((name) => (
                            <Link
                                key={name}
                                to='/machines/$name'
                                params={{name}}
                                className='text-(--mz-primary-text) hover:underline'
                            >
                                {name}
                            </Link>
                        ))}
                        {c.fix && (
                            <details className='text-(--mz-text-dim)'>
                                <summary className='cursor-pointer text-(--mz-primary-text)'>{t.howToFix}</summary>
                                <p className='mt-1.5 text-(--mz-text)'>{c.fix}</p>
                            </details>
                        )}
                    </div>
                )}
            </div>
            <div className='shrink-0 self-start'>
                {c.state === 'fail' ? (
                    <InfoTip
                        size='sm'
                        about={c.title}
                    >
                        {t.failStays}
                    </InfoTip>
                ) : (
                    <DismissButton
                        title={c.title}
                        busy={busy}
                        onDismiss={onDismiss}
                    />
                )}
            </div>
        </li>
    )
}

/** Dismiss until it changes, or a menu of the other two. */
function DismissButton({title, busy, onDismiss}: {title: string; busy: boolean; onDismiss: (until: Until) => void}) {
    return (
        <div className='flex overflow-hidden rounded-lg border border-(--mz-border-strong)'>
            <Button
                variant='ghost'
                size='sm'
                className='rounded-none'
                disabled={busy}
                title={t.untilHint.change}
                onClick={() => onDismiss('change')}
            >
                {t.dismiss}
            </Button>
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant='ghost'
                        size='icon-sm'
                        className='rounded-none border-l border-(--mz-border-strong)'
                        disabled={busy}
                        aria-label={t.dismissMore(title)}
                    >
                        <ChevronDown />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    align='end'
                    className='w-64'
                >
                    {(['change', 'release', 'week'] as const).map((until) => (
                        <DropdownMenuItem
                            key={until}
                            onSelect={() => onDismiss(until)}
                            className='flex-col items-start gap-0.5'
                        >
                            <span className='text-sm font-medium'>{t.until[until]}</span>
                            <span className='text-xs text-(--mz-text-dim)'>{t.untilHint[until]}</span>
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    )
}

/** The diagnostics report, previewed exactly as it saves, then downloaded as Markdown or JSON. */
function DiagnosticsButton() {
    const [open, setOpen] = useState(false)
    const report = useQuery({...diagnosticsQuery, enabled: open}).data
    return (
        <>
            <Button
                variant='secondary'
                onClick={() => setOpen(true)}
            >
                <FileText />
                {t.diagnostics}
            </Button>
            <Dialog
                open={open}
                onOpenChange={setOpen}
            >
                <DialogContent className='sm:max-w-3xl'>
                    <DialogHeader>
                        <DialogTitle>{t.diagnostics}</DialogTitle>
                        <DialogDescription>{t.diagnosticsDescription}</DialogDescription>
                    </DialogHeader>
                    <pre className='max-h-[60vh] overflow-auto rounded-md border border-(--mz-border) p-3 font-mono text-xs whitespace-pre-wrap'>
                        {report?.markdown ?? t.loading}
                    </pre>
                    <DialogFooter>
                        <Button
                            variant='secondary'
                            disabled={!report}
                            onClick={() =>
                                report &&
                                download('dotdash-diagnostics.json', JSON.stringify(report.report, null, 2) + '\n')
                            }
                        >
                            <Download />
                            JSON
                        </Button>
                        <Button
                            disabled={!report}
                            onClick={() => report && download('dotdash-diagnostics.md', report.markdown)}
                        >
                            <Download />
                            Markdown
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}
