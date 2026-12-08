import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {ChevronDown, FilePenLine, Info, Server, ShieldCheck, TriangleAlert} from 'lucide-react'
import {useId, useState} from 'react'

import {applyQuery} from '@/features/apply/api'
import {notifyError} from '@/features/auth/StepUp'
import {channelOf, machinesQuery, shownName, type Machine} from '@/features/machines/api'
import {canOwn, nameRelease, ticketWhy, within, type Offer} from '@/features/machines/release'
import {TicketDialog, useTickets} from '@/features/machines/Tickets'
import {byVersion, HOURS, KIND_ICON, KINDS, newestOf, ownRelease, type Line} from '@/features/overview/overview'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'
import {toast} from '@/shared/ui/Toast'

import {asEdit, draftChanged, networkQuery, saveNetwork} from './api'

const t = en.network.update
const because = en.machine.updating.because

type Pick = Line | 'all'
type Props = {open: boolean; onOpenChange: (open: boolean) => void; kind?: Line}

/**
 * Update now, in three steps: choose the release and a kind or machines; confirm when each installs it (or, for a
 * release that needs you first, a ticket per machine); then it waits in the draft for Publish, the dialog closing on
 * the saved-to-draft toast where it was opened. It means "install it, then stay": the kind or the machine stays on it
 * until set back to Nightly. The cover apps, on dotdash-utils' releases, are a line of their own: Release lists theirs
 * apart, and picking one leaves dotdash's kinds out. A machine whose document can't take the release (one that needs
 * you, an older morzer, its sync off) says why, with its ticket.
 */
export function UpdateDialog({open, onOpenChange, kind}: Props) {
    return open ? (
        <Flow
            onOpenChange={onOpenChange}
            kind={kind}
        />
    ) : null
}

function Flow({onOpenChange, kind}: Omit<Props, 'open'>) {
    const id = useId()
    const network = useSuspenseQuery(networkQuery).data
    const machines = useSuspenseQuery(machinesQuery).data
    const preview = useQuery(applyQuery).data
    const apps = machines.some((m) => m.kind === 'app')
    // dotdash's kinds, or the cover apps (utils): each line's kinds here and the releases its channels offer.
    const kindsOf = (utils: boolean): Line[] =>
        utils ? (apps ? ['app'] : []) : KINDS.filter((k) => machines.some((m) => m.kind === k))
    const versionsOf = (utils: boolean) =>
        [
            ...new Set(
                (utils ? ['app'] : KINDS)
                    .flatMap((k) => [newestOf(network, k), ...(network.offered?.[k] ?? [])])
                    .filter((v): v is string => !!v),
            ),
        ].sort((a, b) => byVersion(b, a))
    const [utils, setUtils] = useState(kind === 'app')
    const kinds = kindsOf(utils)
    const [version, setVersion] = useState(versionsOf(utils)[0] ?? '')
    const [mode, setMode] = useState<'kind' | 'machines'>('kind')
    const [pick, setPick] = useState<Pick>(kind ?? kinds[0] ?? 'server')
    const [chosen, setChosen] = useState<Set<string>>(new Set())
    const [step, setStep] = useState<'choose' | 'confirm'>('choose')
    const tickets = useTickets()
    const queryClient = useQueryClient()

    const ofPick = (p: Pick) => machines.filter((m) => (p === 'all' ? kinds.includes(m.kind as Line) : m.kind === p))
    // A kind's update moves its machines with a release of their own to the kind's line; one that holds stays.
    const targets =
        mode === 'kind'
            ? ofPick(pick).filter((m) => ownRelease(m) !== 'hold')
            : machines.filter((m) => chosen.has(m.name))
    // The release as each one's own channel says it (a cover app's, its product's), and why its document can't take it.
    const offerOf = (m: Machine): Offer => {
        const r = network.channels?.[channelOf(m)]?.newest
        return r?.version === version
            ? {version, from: 'channel', rollbackSafe: r.rollback_safe, unattended: r.unattended}
            : {version, from: 'channel', rollbackSafe: null}
    }
    const whyOf = (m: Machine) => ticketWhy(m, offerOf(m), false)
    const needsYou = targets.length > 0 && targets.every((m) => whyOf(m) === 'needsYou')
    const safe = targets.length > 0 && targets.every((m) => offerOf(m).rollbackSafe === true)
    const options = (u: boolean) =>
        versionsOf(u).map((v, i) => (
            <option
                key={v}
                value={`${u}:${v}`}
            >
                {i === 0 ? t.newest(v) : v}
            </option>
        ))
    const drafted =
        preview?.machines
            .filter((m) => m.state === 'first' || m.state === 'changed')
            .reduce((n, m) => n + (m.changes?.length ?? 0), 0) ?? 0
    const [one, many] = mode === 'kind' && pick !== 'all' ? t.kinds[pick] : []
    const who = one && many ? `${targets.length} ${targets.length === 1 ? one : many}` : t.machinesWord(targets.length)

    const add = useMutation({
        mutationFn: async () => {
            if (mode === 'kind') {
                const set = Object.fromEntries((pick === 'all' ? kinds : [pick]).map((k) => [`${k}_release`, version]))
                await saveNetwork({...asEdit(network), ...set})
                await nameRelease(
                    targets.filter((m) => ownRelease(m) !== null),
                    null,
                )
            } else await nameRelease(targets, version)
        },
        onSuccess: async () => {
            await Promise.all([draftChanged(queryClient), queryClient.invalidateQueries({queryKey: ['machines']})])
            const after =
                mode === 'machines'
                    ? t.after(
                          targets.length === 1 && targets[0] ? shownName(targets[0]) : who,
                          targets.length === 1,
                          version,
                      )
                    : t.after(pick === 'all' ? t.allMachines : (en.network.kindRelease[pick] ?? who), false, version)
            toast({
                title: en.machine.saved,
                description: drafted ? `${after}. ${t.withOthers(drafted)}` : after,
                tone: 'success',
            })
            onOpenChange(false)
        },
        onError: notifyError,
    })

    if (step === 'confirm' && needsYou)
        return (
            <>
                <DialogFrame
                    open
                    onOpenChange={onOpenChange}
                    title={t.needsYouTitle(version)}
                    description={t.needsYouLine}
                    footer={
                        <Button
                            variant='ghost'
                            className='ml-auto'
                            onClick={() => onOpenChange(false)}
                        >
                            {en.kit.close}
                        </Button>
                    }
                >
                    <p className='k-callout'>
                        <TriangleAlert className='k-icon text-(--mz-warning)' />
                        <span>
                            <strong>{t.needsYouDo}</strong>
                            {t.needsYouThen}
                        </span>
                    </p>
                    <div className='k-rows k-rows--bare mt-2'>
                        {targets.map((m) => {
                            const Icon = KIND_ICON[m.kind] ?? Server
                            return (
                                <div
                                    key={m.name}
                                    className='sp-row sp-row--lead'
                                >
                                    <span className='k-row__lead'>
                                        <Icon className='k-icon' />
                                    </span>
                                    <span className='sp-row__main'>
                                        <span className='k-strong'>{shownName(m)}</span>
                                        <span className='sp-row__meta'>
                                            {[m.release, m.staged && t.staged(m.staged)].filter(Boolean).join(' · ')}
                                        </span>
                                    </span>
                                    <Button
                                        size='sm'
                                        disabled={!m.joined}
                                        loading={tickets.make.isPending && tickets.make.variables?.name === m.name}
                                        onClick={() =>
                                            tickets.make.mutate({name: m.name, body: {action: 'update', version}})
                                        }
                                    >
                                        {t.makeTicket}
                                    </Button>
                                </div>
                            )
                        })}
                    </div>
                </DialogFrame>
                <TicketDialog
                    issued={tickets.issued}
                    onClose={tickets.close}
                />
            </>
        )

    if (step === 'confirm')
        return (
            <>
                <DialogFrame
                    open
                    onOpenChange={onOpenChange}
                    title={t.confirmTitle(who, version)}
                    description={t.confirmLine(one ?? 'machine', one && pick !== 'all' ? HOURS[pick] : undefined)}
                    footer={
                        <>
                            {drafted > 0 && (
                                <span className='k-dialog__note'>
                                    <FilePenLine className='k-icon k-icon--sm' />
                                    {t.joins(drafted)}
                                </span>
                            )}
                            <Button
                                variant='ghost'
                                className={drafted ? undefined : 'ml-auto'}
                                onClick={() => setStep('choose')}
                            >
                                {t.back}
                            </Button>
                            <Button
                                variant='primary'
                                loading={add.isPending}
                                onClick={() => add.mutate()}
                            >
                                {t.add}
                            </Button>
                        </>
                    }
                >
                    <div className='k-rows k-rows--bare'>
                        {targets.map((m) => {
                            const Icon = KIND_ICON[m.kind] ?? Server
                            const why = whyOf(m)
                            return (
                                <div
                                    key={m.name}
                                    className='sp-row sp-row--lead'
                                >
                                    <span className='k-row__lead'>
                                        <Icon className='k-icon' />
                                    </span>
                                    <span className='sp-row__main'>
                                        <span className='k-strong'>{shownName(m)}</span>
                                        <span className='sp-row__meta'>
                                            {[
                                                m.release ? t.fromTo(m.release, version) : version,
                                                why && because[why](version, m.morzer ?? null),
                                            ]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </span>
                                    </span>
                                    {why ? (
                                        <Button
                                            size='sm'
                                            disabled={!m.joined}
                                            loading={tickets.make.isPending && tickets.make.variables?.name === m.name}
                                            onClick={() =>
                                                tickets.make.mutate({name: m.name, body: {action: 'update', version}})
                                            }
                                        >
                                            {t.makeTicket}
                                        </Button>
                                    ) : (
                                        <span className='k-dim'>{within(m)}</span>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                    <div className='k-fields mt-3 gap-2'>
                        {safe && (
                            <p className='k-callout'>
                                <ShieldCheck className='k-icon' />
                                <span>
                                    <strong>{t.safeTitle}</strong> {t.safeLine}
                                </span>
                            </p>
                        )}
                        <p className='k-callout'>
                            <Info className='k-icon' />
                            <span>
                                <strong>{t.stayTitle(version)}</strong>{' '}
                                {mode === 'kind'
                                    ? t.stayKind(pick === 'all' ? t.everyKind : en.network.kindRelease[pick])
                                    : t.stayMachines}
                            </span>
                        </p>
                    </div>
                </DialogFrame>
                <TicketDialog
                    issued={tickets.issued}
                    onClose={tickets.close}
                />
            </>
        )

    return (
        <DialogFrame
            open
            onOpenChange={onOpenChange}
            title={t.title}
            description={t.line}
            footer={
                <>
                    <span className='k-dialog__note'>{mode === 'machines' ? t.chosen(targets.length) : t.next}</span>
                    <Button
                        variant='ghost'
                        onClick={() => onOpenChange(false)}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        variant='primary'
                        disabled={!version || targets.length === 0}
                        onClick={() => setStep('confirm')}
                    >
                        {t.continue}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <div className='k-field'>
                    <label
                        className='k-label'
                        htmlFor={`${id}-release`}
                    >
                        {t.release}
                    </label>
                    <div className='k-select-wrap'>
                        <select
                            id={`${id}-release`}
                            className='k-select'
                            value={`${utils}:${version}`}
                            onChange={(e) => {
                                const [line = '', v = ''] = e.target.value.split(':')
                                const next = line === 'true'
                                // Another line: its first kind, and no machine of the other chosen.
                                if (next !== utils) {
                                    setUtils(next)
                                    setPick(kindsOf(next)[0] ?? 'server')
                                    setChosen(new Set())
                                }
                                setVersion(v)
                            }}
                        >
                            {apps
                                ? [false, true].map((u) => (
                                      <optgroup
                                          key={String(u)}
                                          label={u ? t.lines.utils : t.lines.dotdash}
                                      >
                                          {options(u)}
                                      </optgroup>
                                  ))
                                : options(false)}
                        </select>
                        <ChevronDown className='k-icon' />
                    </div>
                </div>
                <div className='k-field'>
                    <span
                        className='k-label'
                        id={`${id}-what`}
                    >
                        {t.what}
                    </span>
                    <SegmentedControl
                        aria-label={t.what}
                        value={mode}
                        onChange={setMode}
                        options={[
                            {value: 'kind', label: t.aKind},
                            {value: 'machines', label: t.chosenMachines},
                        ]}
                    />
                </div>
                {mode === 'kind' ? (
                    <div
                        role='radiogroup'
                        aria-labelledby={`${id}-what`}
                    >
                        {[...kinds, ...(kinds.length > 1 ? (['all'] as const) : [])].map((p) => {
                            const mine = ofPick(p)
                            const follow = mine.filter((m) => ownRelease(m) !== 'hold')
                            const keep = mine.filter((m) => ownRelease(m) === 'hold')
                            const leave = follow.filter((m) => ownRelease(m) !== null)
                            const runs = [...new Set(follow.map((m) => m.release).filter(Boolean))].join(', ')
                            const meta = [
                                p === 'all'
                                    ? t.machinesWord(follow.length).toLowerCase()
                                    : follow.map(shownName).join(', '),
                                runs && t.on(runs),
                                leave.length > 0 && t.leave(leave.map((m) => m.name).join(', '), leave.length),
                                keep.length > 0 && t.keeps(keep.map((m) => m.name).join(', '), keep.length),
                            ]
                            return (
                                <label
                                    key={p}
                                    className='sp-choice'
                                >
                                    <input
                                        type='radio'
                                        name={`${id}-kind`}
                                        className='k-check'
                                        checked={pick === p}
                                        onChange={() => setPick(p)}
                                    />
                                    <span className='sp-choice__main'>
                                        <span>{p === 'all' ? t.everyKind : en.network.kindRelease[p]}</span>
                                        <span className='sp-choice__meta'>{meta.filter(Boolean).join(' · ')}</span>
                                    </span>
                                </label>
                            )
                        })}
                    </div>
                ) : (
                    <div
                        className='k-rows k-rows--bare'
                        role='group'
                        aria-labelledby={`${id}-what`}
                    >
                        {machines
                            .filter((m) => kinds.includes(m.kind as Line) && canOwn(m))
                            .map((m) => {
                                const Icon = KIND_ICON[m.kind] ?? Server
                                const own = ownRelease(m)
                                return (
                                    <label
                                        key={m.name}
                                        className='sp-row sp-row--check'
                                    >
                                        <input
                                            type='checkbox'
                                            className='k-check'
                                            checked={chosen.has(m.name)}
                                            onChange={(e) => {
                                                const next = new Set(chosen)
                                                if (e.target.checked) next.add(m.name)
                                                else next.delete(m.name)
                                                setChosen(next)
                                            }}
                                        />
                                        <span className='k-row__lead'>
                                            <Icon className='k-icon' />
                                        </span>
                                        <span>{shownName(m)}</span>
                                        <span className='sp-row__meta'>
                                            {[m.release, own === 'hold' && t.holdsOwn].filter(Boolean).join(' · ')}
                                        </span>
                                    </label>
                                )
                            })}
                    </div>
                )}
            </div>
        </DialogFrame>
    )
}
