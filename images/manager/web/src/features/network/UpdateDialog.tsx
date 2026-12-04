import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {ChevronDown, CircleArrowUp, FilePenLine, Info, Server, ShieldCheck, TriangleAlert} from 'lucide-react'
import {useId, useState} from 'react'

import {applyQuery} from '@/features/apply/api'
import {notifyError} from '@/features/auth/StepUp'
import {editMachine, machinesQuery, type Machine, type Settings} from '@/features/machines/api'
import {TicketDialog, useTickets} from '@/features/machines/Tickets'
import {byVersion, KIND_ICON, KINDS, newestOf, ownRelease, SCHEDULE, type Kind} from '@/features/overview/overview'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'
import {toast} from '@/shared/ui/Toast'

import {asEdit, draftChanged, networkQuery, saveNetwork} from './api'

const t = en.network.update

type Pick = Kind | 'all'
type Props = {open: boolean; onOpenChange: (open: boolean) => void; kind?: Kind}

/**
 * Update now, in three steps: choose the release and a kind or machines; confirm when each installs it (or, for a
 * release that needs you first, a ticket per machine); then it waits in the draft for Publish. It means "install it,
 * then stay": the kind or the machine stays on it until set back to Nightly.
 */
export function UpdateDialog({open, onOpenChange, kind}: Props) {
    return open ? (
        <Flow
            onOpenChange={onOpenChange}
            kind={kind}
        />
    ) : null
}

/** "within a minute of Publish", "within 15 min of Publish": by its sync interval, 15 minutes when unset. */
const within = (m: Machine) => {
    const every = m.sync?.interval ?? 900
    return every <= 60 ? t.withinMinute : t.withinMinutes(Math.round(every / 60))
}

const canOwn = (m: Machine) => 'release' in m.settings

function Flow({onOpenChange, kind}: Omit<Props, 'open'>) {
    const id = useId()
    const network = useSuspenseQuery(networkQuery).data
    const machines = useSuspenseQuery(machinesQuery).data
    const preview = useQuery(applyQuery).data
    const kinds = KINDS.filter((k) => machines.some((m) => m.kind === k))
    const versions = [
        ...new Set(
            KINDS.flatMap((k) => [newestOf(network, k), ...(network.offered?.[k] ?? [])]).filter(
                (v): v is string => !!v,
            ),
        ),
    ].sort((a, b) => byVersion(b, a))
    const [version, setVersion] = useState(versions[0] ?? '')
    const [mode, setMode] = useState<'kind' | 'machines'>('kind')
    const [pick, setPick] = useState<Pick>(kind ?? kinds[0] ?? 'server')
    const [chosen, setChosen] = useState<Set<string>>(new Set())
    const [step, setStep] = useState<'choose' | 'confirm'>('choose')
    const tickets = useTickets()
    const queryClient = useQueryClient()
    const navigate = useNavigate()

    const ofPick = (p: Pick) => machines.filter((m) => (p === 'all' ? kinds.includes(m.kind as Kind) : m.kind === p))
    const targets =
        mode === 'kind'
            ? ofPick(pick).filter((m) => ownRelease(m) === null)
            : machines.filter((m) => chosen.has(m.name))
    const infoKind = mode === 'kind' && pick !== 'all' ? pick : (targets[0]?.kind ?? 'server')
    const info = [network.channels?.[infoKind]?.newest].find((r) => r?.version === version)
    const needsYou = !!info && !(info.rollback_safe && info.unattended)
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
            } else
                for (const m of targets.filter(canOwn))
                    await editMachine(m.name, {settings: {...m.settings, release: version} as Settings})
        },
        onSuccess: async () => {
            await Promise.all([draftChanged(queryClient), queryClient.invalidateQueries({queryKey: ['machines']})])
            toast({
                title:
                    mode === 'machines'
                        ? t.after(targets.length === 1 ? (targets[0]?.name ?? who) : who, targets.length === 1, version)
                        : t.after(
                              pick === 'all' ? t.allMachines : (en.network.kindRelease[pick] ?? who),
                              false,
                              version,
                          ),
                description: drafted ? t.withOthers(drafted) : undefined,
                icon: CircleArrowUp,
            })
            onOpenChange(false)
            await navigate({to: '/apply'})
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
                                        <span className='k-strong'>{m.name}</span>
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
            <DialogFrame
                open
                onOpenChange={onOpenChange}
                title={t.confirmTitle(who, version)}
                description={t.confirmLine(one ?? 'machine', one && pick !== 'all' ? SCHEDULE[pick] : undefined)}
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
                        return (
                            <div
                                key={m.name}
                                className='sp-row sp-row--lead'
                            >
                                <span className='k-row__lead'>
                                    <Icon className='k-icon' />
                                </span>
                                <span className='sp-row__main'>
                                    <span className='k-strong'>{m.name}</span>
                                    <span className='sp-row__meta'>
                                        {m.release ? t.fromTo(m.release, version) : version}
                                    </span>
                                </span>
                                <span className='k-dim'>{within(m)}</span>
                            </div>
                        )
                    })}
                </div>
                <div className='k-fields mt-3 gap-2'>
                    {info?.rollback_safe && (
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
                            value={version}
                            onChange={(e) => setVersion(e.target.value)}
                        >
                            {versions.map((v, i) => (
                                <option
                                    key={v}
                                    value={v}
                                >
                                    {i === 0 ? t.newest(v) : v}
                                </option>
                            ))}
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
                            const follow = mine.filter((m) => ownRelease(m) === null)
                            const keep = mine.filter((m) => ownRelease(m) !== null)
                            const runs = [...new Set(follow.map((m) => m.release).filter(Boolean))].join(', ')
                            const meta = [
                                p === 'all'
                                    ? t.machinesWord(follow.length).toLowerCase()
                                    : follow.map((m) => m.name).join(', '),
                                runs && t.on(runs),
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
                            .filter((m) => kinds.includes(m.kind as Kind) && canOwn(m))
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
                                        <span>{m.name}</span>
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
