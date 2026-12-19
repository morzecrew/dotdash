import {
    Button as UiButton,
    cn,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    DropdownMenu,
    DropdownMenuTrigger,
    Field,
    FieldHint,
    Input,
    Label,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    Archive,
    ArrowLeftRight,
    ArrowRight,
    Check,
    ChevronDown,
    CircleArrowUp,
    CircleX,
    Copy,
    CopyPlus,
    Download,
    ExternalLink,
    FilePenLine,
    Info,
    LoaderCircle,
    LogOut,
    Pencil,
    RefreshCw,
    RotateCcw,
    ShieldCheck,
    Terminal,
    Trash2,
    TriangleAlert,
    type LucideIcon,
    UserCheck,
} from 'lucide-react'
import {useEffect, useId, useRef, useState, type ReactNode} from 'react'

import {observeNow} from '@/features/apply/api'
import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {draftChanged, networkQuery} from '@/features/network/api'
import {api, unwrap} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Button, buttonClass} from '@/shared/ui/Button'
import {Code} from '@/shared/ui/Code'
import {ConfirmDialog, DialogFrame} from '@/shared/ui/Dialog'
import {FormError} from '@/shared/ui/FormError'
import {MenuContent, MenuItem, MenuLabel, MenuSeparator} from '@/shared/ui/Menu'
import {SecretField} from '@/shared/ui/SecretField'
import {Hint} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'
import {useNow} from '@/shared/useNow'

import {
    cancelTicket,
    kindLabel,
    machineQuery,
    machinesQuery,
    makeTicket,
    shownName,
    ticketCommand,
    ticketQuery,
    type Machine,
    type Ticket,
    type TicketRequest,
} from './api'
import {pollsEvery} from './health'
import {AddMachineDialog, SettingsDialog, useRemove} from './MachineEdit'
import type {Choices, Kind} from './MachineForm'
import {nameRelease, releaseNotes, ticketWhy, TIMER, within, type Offer} from './release'
import {UpstreamsField} from './UpstreamsField'
import {parse, type Problem} from './upstreams'

const t = en.ticket
const m = en.machine
const f = en.forms

type Issued = {
    name: string
    // How the dialog names it, and how its command reaches it: a cover app's runs on its host.
    label: string
    via: string
    action: TicketRequest['action']
    ticket: Ticket
    version?: string
    from?: string | null
}

/** Makes a ticket behind the step-up, and holds the one made for its dialog. */
export function useTickets() {
    const stepUp = useStepUp()
    const [issued, setIssued] = useState<Issued | null>(null)
    const make = useMutation({
        mutationFn: async ({
            name,
            body,
            from,
            label,
        }: {
            name: string
            body: TicketRequest
            from?: string | null
            label?: string
        }) => {
            const ticket = await stepUp(() => makeTicket(name, body))
            // The machine it is for: a cover app's, made on its host, is the app's own.
            const via = /\| (ssh \S+ sh) \|/.exec(ticket.command)?.[1] ?? `ssh root@${name} sh`
            return {
                name: ticket.machine,
                label: label ?? ticket.machine,
                via,
                action: body.action,
                version: body.version ?? undefined,
                from,
                ticket,
            }
        },
        onSuccess: setIssued,
    })
    return {make, issued, close: () => setIssued(null)}
}

/** Whether a ticket's machine has done what its action asks: joined with its facts in, or released. */
export const settled = (action: TicketRequest['action'], machine: Machine | undefined) =>
    action === 'release'
        ? machine !== undefined && !machine.joined
        : !!machine?.joined && (machine.kind === 'app' || machine.facts_at != null)

/** The states after which a ticket's dialog stops polling it. */
const ENDED = new Set(['done', 'failed', 'expired', 'cancelled'])

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/**
 * A ticket's one-liner, its expiry counting down and its warnings; then, while the operator runs it, the ticket and
 * the machine polled, as three steps: fetched, running, done (or what failed, as its post said). Cancel spends it
 * unused; closing leaves the run going, and an update's tile follows it.
 */
export function TicketDialog({issued, onClose}: {issued: Issued | null; onClose: () => void}) {
    return issued ? (
        <IssuedTicket
            key={issued.ticket.ref}
            issued={issued}
            onClose={onClose}
        />
    ) : null
}

type Step = {icon: LucideIcon; state: 'done' | 'running' | 'waiting' | 'bad'; text: ReactNode; meta?: ReactNode}

function IssuedTicket({issued, onClose}: {issued: Issued; onClose: () => void}) {
    const id = useId()
    const now = useNow()
    const queryClient = useQueryClient()
    const [via, setVia] = useState(issued.via)
    const ticket = useQuery({
        ...ticketQuery(issued.ticket.ref),
        refetchInterval: (q) => (ENDED.has(q.state.data?.state ?? '') ? false : 2000),
        retry: false,
    }).data
    const state = ticket?.state ?? 'open'
    const ended = state === 'failed' || state === 'expired' || state === 'cancelled'
    const update = issued.action === 'update'
    const uninstall = issued.action === 'uninstall'
    // A machine taken over is in the draft only once its script's output is in: 404 until then.
    const machine = useQuery({
        ...machineQuery(issued.name),
        enabled: !ended,
        refetchInterval: 3000,
        retry: false,
    }).data
    // An update is done once its script says so: the row shows the release at the manager's next round.
    // An uninstalled cover app is gone from the draft once its script says so: its 404 says nothing earlier.
    // Its own output in first: a machine taken over again is joined, its facts in, before its script runs.
    const done = state === 'done' && (update || uninstall || settled(issued.action, machine))
    const told = useRef(false)
    useEffect(() => {
        if (done) void draftChanged(queryClient)
        if (!update || told.current || (!done && state !== 'failed')) return
        told.current = true
        void queryClient.invalidateQueries({queryKey: ['machines']})
        if (done)
            toast({title: t.updatedTo(issued.label, issued.version ?? ''), description: t.updatedNext, tone: 'success'})
        else
            toast({
                title: t.updateFailed(issued.label, issued.from ?? null),
                description: ticket?.said ?? undefined,
                tone: 'danger',
            })
    }, [done, state, update, issued, ticket?.said, queryClient])
    const cancel = useMutation({
        mutationFn: () => cancelTicket(issued.ticket.ref),
        onSuccess: onClose,
        onError: notifyError,
    })
    const command = ticketCommand(issued.ticket.url, via || issued.via)
    const left = Math.max(0, Math.round(issued.ticket.expires_at - now / 1000))
    const fetched = state !== 'open' && state !== 'expired' && state !== 'cancelled'
    const final =
        issued.action === 'release'
            ? t.steps.released
            : update
              ? t.steps.runs(issued.version ?? '')
              : uninstall
                ? t.steps.uninstalled
                : t.steps.joined
    const steps: Step[] = [
        {
            icon: fetched ? Check : Terminal,
            state: fetched ? 'done' : state === 'open' ? 'running' : 'waiting',
            text: fetched ? <strong>{t.steps.fetched}</strong> : t.steps.waitingYou,
            meta: state === 'open' ? t.expiresIn(left) : undefined,
        },
        {
            icon: state === 'failed' ? CircleX : state === 'done' || done ? Check : LoaderCircle,
            state:
                state === 'failed'
                    ? 'bad'
                    : state === 'done' || done
                      ? 'done'
                      : state === 'running'
                        ? 'running'
                        : 'waiting',
            text: (
                <>
                    <strong>{t.steps.running(issued.label)}</strong>
                    {update && state === 'running' && ` · ${t.steps.installing}`}
                </>
            ),
            meta:
                state === 'running'
                    ? t.steps.waitingOutput
                    : state === 'failed'
                      ? (ticket?.said ?? t.failed)
                      : undefined,
        },
        {
            icon: issued.action === 'release' ? LogOut : update ? CircleArrowUp : uninstall ? Trash2 : UserCheck,
            state: done ? 'done' : 'waiting',
            text: done ? <strong>{final}</strong> : final,
            meta: done && update ? t.updatedNext : undefined,
        },
    ]
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && onClose()}
            size='lg'
            title={
                update
                    ? m.updateTitle(issued.label, issued.version ?? '')
                    : t.title(t.actions[issued.action] ?? issued.action, issued.label)
            }
            description={t.description(issued.label)}
            note={state === 'open' || state === 'running' ? t.closeNote(update) : undefined}
            footer={
                <>
                    {done && issued.action !== 'release' && !update && (
                        <Link
                            to='/apply'
                            className={buttonClass({variant: 'primary'})}
                        >
                            {t.openApply}
                        </Link>
                    )}
                    {(state === 'open' || state === 'running') && (
                        <Button
                            variant='ghost'
                            loading={cancel.isPending}
                            onClick={() => cancel.mutate()}
                        >
                            {t.cancel}
                        </Button>
                    )}
                    <Button
                        variant='ghost'
                        onClick={onClose}
                    >
                        {t.close}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <div className='k-field'>
                    <label
                        className='k-label'
                        htmlFor={`${id}-via`}
                    >
                        {t.via}
                    </label>
                    <input
                        id={`${id}-via`}
                        className='k-input k-mono'
                        value={via}
                        spellCheck={false}
                        autoComplete='off'
                        onChange={(e) => setVia(e.target.value)}
                    />
                    <span className='k-hint'>{t.viaHint}</span>
                </div>
                <div data-testid='ticket-command'>
                    <Code
                        block
                        value={command}
                    />
                </div>
            </div>
            {issued.ticket.warnings.map((w) => (
                <div
                    key={w}
                    className='k-callout mp-callout--warn mt-4'
                >
                    <TriangleAlert className='k-icon' />
                    <span>{w}</span>
                </div>
            ))}
            {state === 'expired' || state === 'cancelled' ? (
                <div className='k-callout mp-callout--warn mt-4'>
                    <TriangleAlert className='k-icon' />
                    <span>{state === 'expired' ? t.expired : t.cancelled}</span>
                </div>
            ) : (
                <div
                    className='k-timeline mt-4'
                    aria-live='polite'
                >
                    {steps.map((s, i) => (
                        <div
                            key={i}
                            className={cn(
                                'k-tl',
                                s.state === 'bad' && 'k-tl--bad',
                                s.state === 'waiting' && 'is-waiting',
                            )}
                        >
                            <span className={cn('k-tl__icon', s.state === 'running' && 'is-running')}>
                                <s.icon
                                    className={cn(
                                        'k-icon',
                                        s.state === 'running' && s.icon === LoaderCircle && 'k-icon--spin',
                                    )}
                                />
                            </span>
                            <div className='k-tl__main'>
                                <p className='k-tl__text'>{s.text}</p>
                                {s.meta && <p className='k-tl__meta whitespace-pre-wrap'>{s.meta}</p>}
                            </div>
                            <span className='k-tl__time'>{i === 0 && state === 'open' ? clock(left) : null}</span>
                        </div>
                    ))}
                </div>
            )}
            {state === 'failed' && <p className='k-hint mt-2'>{t.failedHint}</p>}
        </DialogFrame>
    )
}

const KINDS: Kind[] = ['server', 'relay', 'canary', 'utility']

/**
 * What Add machine's Take over instead hands on: the name, kind, a server's group and the credential typed there; n,
 * so each hand-off mounts the dialog afresh.
 */
type Handed = {name: string; kind: Kind; group: string; credentials: string; n: number}

/**
 * Add machine's Take over instead, for the page holding both dialogs: give `from` to TakeOverDialog, with its n as
 * the key, and `instead` to AddMachineDialog's onTakeOver.
 */
export function useTakeOverInstead() {
    const [from, setFrom] = useState<Handed | null>(null)
    return {
        from,
        instead: (name: string, kind: Kind, group: string, credentials: string) =>
            setFrom((h) => ({name, kind, group, credentials, n: (h?.n ?? 0) + 1})),
    }
}

/**
 * Takes over a machine set up by hand: its name, its kind, and what its kind needs to land. from: what Add machine
 * handed over, open with it from the start, both still editable.
 */
export function TakeOverDialog({choices, from}: {choices: Choices; from?: Handed | null}) {
    const id = useId()
    const [open, setOpen] = useState(!!from)
    const [name, setName] = useState(from?.name ?? '')
    const [kind, setKind] = useState<Kind>(from?.kind ?? 'server')
    const [group, setGroup] = useState(from?.group ?? '')
    const [watches, setWatches] = useState('')
    const [credentials, setCredentials] = useState(from?.credentials ?? '')
    const {make, issued, close} = useTickets()
    return (
        <>
            <Dialog
                open={open}
                onOpenChange={setOpen}
            >
                <DialogTrigger asChild>
                    <Button>
                        <Download className='k-icon' />
                        {m.takeOver}
                    </Button>
                </DialogTrigger>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{m.takeOver}</DialogTitle>
                        <DialogDescription>{m.takeOverDescription}</DialogDescription>
                    </DialogHeader>
                    <form
                        className='flex flex-col gap-4'
                        onSubmit={(e) => {
                            e.preventDefault()
                            make.mutate(
                                {
                                    name: name.trim(),
                                    body: {
                                        action: 'takeover',
                                        kind,
                                        group: (kind === 'server' && group) || null,
                                        watches: (kind === 'canary' && watches) || null,
                                        credentials: credentials || null,
                                    },
                                },
                                {onSuccess: () => setOpen(false)},
                            )
                        }}
                    >
                        <div className='grid gap-4 sm:grid-cols-2'>
                            <Field>
                                <Label htmlFor={`${id}-name`}>{f.name}</Label>
                                <Input
                                    id={`${id}-name`}
                                    value={name}
                                    pattern='[a-z0-9][a-z0-9\-]{0,31}'
                                    required
                                    autoFocus
                                    onChange={(e) => setName(e.target.value)}
                                />
                                <FieldHint>{f.nameHint}</FieldHint>
                            </Field>
                            <Field>
                                <Label htmlFor={`${id}-kind`}>{f.kind}</Label>
                                <select
                                    id={`${id}-kind`}
                                    className='mz-input'
                                    value={kind}
                                    onChange={(e) => setKind(e.target.value as Kind)}
                                >
                                    {KINDS.map((k) => (
                                        <option
                                            key={k}
                                            value={k}
                                        >
                                            {f.choices[k] ?? f.kinds[k]}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                        </div>
                        {kind === 'utility' && <p className='k-hint'>{m.takeOverUtility}</p>}
                        {kind === 'server' && choices.groups.length > 0 && (
                            <Field>
                                <Label htmlFor={`${id}-group`}>{f.group}</Label>
                                <select
                                    id={`${id}-group`}
                                    className='mz-input'
                                    value={group}
                                    onChange={(e) => setGroup(e.target.value)}
                                >
                                    <option value=''>{f.none}</option>
                                    {choices.groups.map((g) => (
                                        <option
                                            key={g}
                                            value={g}
                                        >
                                            {g}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                        )}
                        {kind === 'canary' && (
                            <Field>
                                <Label htmlFor={`${id}-watches`}>{f.watches}</Label>
                                <select
                                    id={`${id}-watches`}
                                    className='mz-input'
                                    value={watches}
                                    onChange={(e) => setWatches(e.target.value)}
                                >
                                    <option value=''>{f.none}</option>
                                    {choices.watchable.map((w) => (
                                        <option
                                            key={w}
                                            value={w}
                                        >
                                            {w}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                        )}
                        <SecretField
                            multiline
                            label={f.credentials}
                            hint={f.credentialsHint}
                            value={credentials}
                            onChange={setCredentials}
                        />
                        <FormError error={make.error} />
                        <DialogFooter>
                            <UiButton
                                type='submit'
                                loading={make.isPending}
                            >
                                <Terminal />
                                {m.makeTicket}
                            </UiButton>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
            <TicketDialog
                issued={issued}
                onClose={close}
            />
        </>
    )
}

/** A command for the operator's terminal, copied with a button. */
export function Command({text}: {text: string}) {
    return (
        <div className='flex items-center gap-2 rounded-lg bg-(--mz-well) py-1.5 pr-1.5 pl-3'>
            <code className='min-w-0 flex-1 font-mono text-xs break-all'>{text}</code>
            <UiButton
                variant='ghost'
                size='icon-sm'
                aria-label={`${en.common.copy}: ${text}`}
                onClick={() => void navigator.clipboard.writeText(text).then(() => toast({title: en.common.copied}))}
            >
                <Copy />
            </UiButton>
        </div>
    )
}

export const SYNC_NOW = 'sudo morzer sync now'
export const SYNC_INTERVAL = 'sudo morzer config set sync.interval=2m'

type Action = 'install' | 'takeover' | 'update' | 'release' | 'sync' | 'remove' | 'like'

/** Whether a key press is the page's own: not typed into a field, nor under a dialog or a menu. */
const pageKey = (e: KeyboardEvent) =>
    !e.metaKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !(
        e.target instanceof HTMLElement &&
        e.target.closest('input, textarea, select, [contenteditable], [role=dialog], [role=menu]')
    )

/**
 * Its header's actions: Install, the one primary, while it is not joined, with Take over beside it in the menu for one
 * set up by hand; Edit, its name among its settings; and the menu, in two groups: what changes in the manager
 * (settings), then what runs on the machine through a command (update, sync, take over again), with release and remove
 * last, in red. E opens Edit while the page has focus.
 */
export function MachineActions({
    machine,
    offer,
    settings,
    onSettings,
    onCover,
    onUninstall,
}: {
    machine: Machine
    offer: Offer | null
    settings: boolean
    onSettings: (open: boolean) => void
    /** A cover app's: Change cover's modal for its host, and its Uninstall. */
    onCover?: () => void
    onUninstall?: () => void
}) {
    const [open, setOpen] = useState<Action | null>(null)
    const {make, issued, close} = useTickets()
    const remove = useRemove(machine.name)
    const ticket = (body: TicketRequest) =>
        make.mutate(
            {name: machine.name, body, label: shownName(machine)},
            {onSuccess: () => setOpen(null), onError: notifyError},
        )
    const shut = (o: boolean) => !o && setOpen(null)
    const client = machine.kind === 'client'
    const joined = machine.joined && !client
    // A cover app comes in by Take over from its host's page, never installed from its own.
    const installs = !machine.joined && !client && machine.kind !== 'app'
    const label = shownName(machine)
    // A cover app has no settings of its own to edit here: its Sync card edits its interval.
    const edits = machine.kind !== 'app' && !machine.removed
    const queryClient = useQueryClient()
    // ponytail: one round reads every machine's facts, as Apply's does; a per-machine read if a large fleet's round is slow.
    const read = useMutation({
        mutationFn: observeNow,
        onSuccess: async () => {
            await queryClient.invalidateQueries()
            toast({title: en.apply.refreshed, tone: 'success'})
        },
        onError: notifyError,
    })
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (!edits || !pageKey(e) || open || settings) return
            if (e.key !== 'e') return
            onSettings(true)
            e.preventDefault()
        }
        document.addEventListener('keydown', key)
        return () => document.removeEventListener('keydown', key)
    }, [edits, open, settings, onSettings])
    // Every action here edits the draft or makes a ticket from it: none finds a machine the draft removed.
    if (machine.removed)
        return (
            <Hint content={m.removedActions}>
                <span tabIndex={0}>
                    <Button disabled>
                        {m.actions}
                        <ChevronDown className='k-icon k-icon--sm' />
                    </Button>
                </span>
            </Hint>
        )
    return (
        <>
            {installs && (
                <Button
                    variant='primary'
                    onClick={() => setOpen('install')}
                >
                    <Terminal className='k-icon' />
                    {m.install}…
                </Button>
            )}
            {joined && machine.kind !== 'app' && (
                <Button
                    variant='ghost'
                    loading={read.isPending}
                    onClick={() => read.mutate()}
                >
                    <RefreshCw className='k-icon' />
                    {en.apply.refresh}
                </Button>
            )}
            {edits && (
                <Button onClick={() => onSettings(true)}>
                    <Pencil className='k-icon' />
                    {m.edit}
                </Button>
            )}
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                    <Button>
                        {m.actions}
                        <ChevronDown className='k-icon k-icon--sm' />
                    </Button>
                </DropdownMenuTrigger>
                <MenuContent
                    aria-label={m.actionsFor(label)}
                    className='w-75'
                >
                    {edits && (
                        <MenuItem
                            icon={Pencil}
                            hint='E'
                            onSelect={() => onSettings(true)}
                        >
                            {m.edit}…
                        </MenuItem>
                    )}
                    {onCover && (
                        <MenuItem
                            icon={ArrowLeftRight}
                            desc={m.changeCoverDesc}
                            onSelect={onCover}
                        >
                            {m.changeCover}…
                        </MenuItem>
                    )}
                    {(machine.kind === 'server' || machine.kind === 'relay') && (
                        <MenuItem
                            icon={CopyPlus}
                            desc={m.addLikeDesc(machine.kind)}
                            onSelect={() => setOpen('like')}
                        >
                            {m.addLike(f.kinds[machine.kind]?.toLowerCase() ?? machine.kind, machine.name)}…
                        </MenuItem>
                    )}
                    {joined && (
                        <>
                            <MenuSeparator />
                            <MenuLabel>{m.onTheMachine}</MenuLabel>
                            {offer && (
                                <MenuItem
                                    icon={CircleArrowUp}
                                    desc={m.updateDesc(offer.from, machine.release ?? '')}
                                    onSelect={() => setOpen('update')}
                                >
                                    {m.updateTo(offer.version)}…
                                </MenuItem>
                            )}
                            <MenuItem
                                icon={RefreshCw}
                                desc={m.syncNowDesc}
                                onSelect={() => setOpen('sync')}
                            >
                                {m.syncNow}…
                            </MenuItem>
                            <MenuItem
                                icon={Download}
                                desc={m.takeOverAgainDesc}
                                onSelect={() => setOpen('takeover')}
                            >
                                {m.takeOverAgain}…
                            </MenuItem>
                        </>
                    )}
                    {installs && (
                        <>
                            <MenuItem
                                icon={Terminal}
                                onSelect={() => setOpen('install')}
                            >
                                {m.install}…
                            </MenuItem>
                            <MenuItem
                                icon={Download}
                                desc={m.takeOverDesc}
                                onSelect={() => setOpen('takeover')}
                            >
                                {m.takeOver}…
                            </MenuItem>
                        </>
                    )}
                    <MenuSeparator />
                    {onUninstall && machine.joined && (
                        <MenuItem
                            icon={Trash2}
                            danger
                            desc={m.uninstallAppDesc}
                            onSelect={onUninstall}
                        >
                            {m.uninstallApp(kindLabel(machine))}…
                        </MenuItem>
                    )}
                    {machine.joined && (
                        <MenuItem
                            icon={LogOut}
                            danger
                            onSelect={() => setOpen('release')}
                        >
                            {m.releaseItem}…
                        </MenuItem>
                    )}
                    <MenuItem
                        icon={Trash2}
                        danger
                        desc={m.removeDesc}
                        onSelect={() => setOpen('remove')}
                    >
                        {m.removeItem}…
                    </MenuItem>
                </MenuContent>
            </DropdownMenu>
            {/* Mounted while open: the upstreams typed, credentials, go with it. */}
            {open === 'install' && (
                <InstallDialog
                    machine={machine}
                    onOpenChange={shut}
                    pending={make.isPending}
                    error={make.error}
                    onTicket={ticket}
                />
            )}
            <ConfirmDialog
                open={open === 'takeover'}
                onOpenChange={shut}
                title={joined ? m.takeOverAgainTitle(label) : m.takeOverTitle(label)}
                description={[
                    joined ? m.takeOverAgainDescription : m.takeOverFirstDescription,
                    machine.kind === 'utility' && m.takeOverUtility,
                    m.ticketNote,
                ]
                    .filter(Boolean)
                    .join(' ')}
                confirm={m.makeTicket}
                icon={Terminal}
                onConfirm={() => ticket({action: 'takeover'})}
            />
            <ConfirmDialog
                open={open === 'release'}
                onOpenChange={shut}
                title={m.releaseTitle(label)}
                description={m.releaseDescription}
                confirm={m.releaseAction}
                danger
                onConfirm={() => ticket({action: 'release'})}
            />
            <ConfirmDialog
                open={open === 'remove'}
                onOpenChange={shut}
                title={m.removeTitle(label)}
                description={m.removeDescription}
                confirm={m.remove}
                icon={Trash2}
                danger
                onConfirm={() => remove.mutate(undefined, {onError: notifyError})}
            />
            {open === 'update' && offer && (
                <UpdateDialog
                    machine={machine}
                    offer={offer}
                    onClose={() => setOpen(null)}
                />
            )}
            {open === 'like' && (
                <AddMachineDialog
                    like={machine}
                    onClose={() => setOpen(null)}
                />
            )}
            {open === 'sync' && (
                <SyncNowDialog
                    machine={machine}
                    onClose={() => setOpen(null)}
                />
            )}
            {settings && (
                <SettingsDialog
                    machine={machine}
                    onOpenChange={onSettings}
                />
            )}
            <TicketDialog
                issued={issued}
                onClose={close}
            />
        </>
    )
}

/** Sync now: the command that fetches and applies its newest document, and the one that fetches more often. */
export function SyncNowDialog({machine, onClose}: {machine: Machine; onClose: () => void}) {
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            title={m.syncNowTitle(machine.name)}
            description={m.syncNowDescription(pollsEvery(machine))}
            footer={
                <Button
                    variant='ghost'
                    className='ml-auto'
                    onClick={onClose}
                >
                    {t.close}
                </Button>
            }
        >
            <div className='k-fields'>
                <Code
                    block
                    value={SYNC_NOW}
                />
                <p className='k-hint'>{m.syncFaster}</p>
                <Code
                    block
                    value={SYNC_INTERVAL}
                />
            </div>
        </DialogFrame>
    )
}

/**
 * Update to a release: through its document where it can take a named release (morzer 0.21 and later, RFC 0068), so
 * the release goes to the draft and Publish installs it within a sync; else by a ticket, the command and the run, for a
 * release that needs you first or a machine that takes no named release. Either way it says which and why, what
 * happens, in what order and how long, and whether it rolls back by itself.
 */
export function UpdateDialog({machine, offer, onClose}: {machine: Machine; offer: Offer; onClose: () => void}) {
    const {make, issued} = useTickets()
    const network = useQuery(networkQuery).data
    const queryClient = useQueryClient()
    const u = m.updating
    const from = machine.release ?? ''
    const timer = TIMER[machine.kind]
    const why = ticketWhy(machine, offer, !!network?.hold_updates)
    const draft = useMutation({
        mutationFn: () => nameRelease([machine], offer.version),
        onSuccess: async () => {
            await Promise.all([draftChanged(queryClient), queryClient.invalidateQueries({queryKey: ['machines']})])
            toast({
                title: m.saved,
                description: en.network.update.after(machine.name, true, offer.version),
                tone: 'success',
            })
            onClose()
        },
        onError: notifyError,
    })
    if (issued)
        return (
            <TicketDialog
                issued={issued}
                onClose={onClose}
            />
        )
    const steps: {icon: LucideIcon; text: string; meta: string; time?: string}[] = [
        why
            ? {icon: Terminal, text: u.step1(machine.name), meta: u.step1Meta, time: u.now}
            : {icon: FilePenLine, text: u.step1Draft(machine.name), meta: u.step1DraftMeta, time: u.now},
        {
            icon: Archive,
            text: u.step2(offer.version),
            meta: u.step2Meta(machine.kind, machine.name),
            time: why ? u.minutes : within(machine),
        },
        {icon: RotateCcw, text: u.step3(from), meta: u.step3Meta},
    ]
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            title={m.updateTitle(machine.name, offer.version)}
            description={u.description(kindLabel(machine), from, offer.from)}
            note={why ? u.signIn : undefined}
            onSubmit={(e) => {
                e.preventDefault()
                if (!why) return draft.mutate()
                make.mutate(
                    {name: machine.name, body: {action: 'update', version: offer.version}, from},
                    {onError: notifyError},
                )
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        className={why ? undefined : 'ml-auto'}
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        loading={why ? make.isPending : draft.isPending}
                    >
                        {why ? (
                            <Terminal className='k-icon k-icon--sm' />
                        ) : (
                            <FilePenLine className='k-icon k-icon--sm' />
                        )}
                        {why ? u.make : u.add}
                    </Button>
                </>
            }
        >
            <p className='k-callout mb-3'>
                {why ? <Terminal className='k-icon' /> : <FilePenLine className='k-icon' />}
                <span>
                    <strong>{why ? u.byTicket : u.byDocument}</strong>{' '}
                    {why ? u.because[why](offer.version, machine.morzer ?? null) : u.documentLine(offer.version)}
                </span>
            </p>
            <div className='mp-versions'>
                <span className='k-t-figure'>{from}</span>
                <ArrowRight className='k-icon k-icon--sm' />
                <span className='k-t-figure'>{offer.version}</span>
                <a
                    className='k-link'
                    href={releaseNotes(offer.version, machine.kind)}
                    target='_blank'
                    rel='noreferrer'
                >
                    {u.notes}
                    <ExternalLink className='k-icon k-icon--sm' />
                </a>
            </div>
            <p className='k-form-section__title'>{u.what}</p>
            <div className='k-timeline mt-1'>
                {steps.map((s) => (
                    <div
                        key={s.text}
                        className='k-tl'
                    >
                        <span className='k-tl__icon'>
                            <s.icon className='k-icon' />
                        </span>
                        <div className='k-tl__main'>
                            <p className='k-tl__text'>
                                <strong>{s.text}</strong>
                            </p>
                            <p className='k-tl__meta'>{s.meta}</p>
                        </div>
                        <span className='k-tl__time'>{s.time}</span>
                    </div>
                ))}
            </div>
            {offer.rollbackSafe === true && why !== 'generation' && (
                <div className='k-callout mt-4'>
                    <ShieldCheck className='k-icon' />
                    <span>
                        <strong>{u.safe(offer.version)}</strong> {timer ? u.safeTimer(timer, !why) : null}
                    </span>
                </div>
            )}
            {!why && (
                <div className='k-callout mt-2'>
                    <Info className='k-icon' />
                    <span>
                        <strong>{u.stays(offer.version)}</strong> {u.staysLine}
                    </span>
                </div>
            )}
            {offer.rollbackSafe === false && (
                <div className='k-callout mp-callout--warn mt-4'>
                    <TriangleAlert className='k-icon' />
                    <span>
                        <strong>{u.unsafe(offer.version)}</strong> {u.unsafeText}
                    </span>
                </div>
            )}
        </DialogFrame>
    )
}

/**
 * Install: the one ticket that asks for a domain and upstreams, which go into its script alone; a server's or relay's
 * certificate over acme-dns, where the manager follows one.
 */
const ISSUERS = ['acme', 'acme-dns'] as const
type Issuer = (typeof ISSUERS)[number]

function InstallDialog({
    machine,
    onOpenChange,
    pending,
    error,
    onTicket,
}: {
    machine: Machine
    onOpenChange: (open: boolean) => void
    pending: boolean
    error: unknown
    onTicket: (body: TicketRequest) => void
}) {
    const id = useId()
    const [domain, setDomain] = useState('')
    const [upstreams, setUpstreams] = useState('')
    const [problems, setProblems] = useState<Problem[]>([])
    const [issuer, setIssuer] = useState<Issuer>('acme')
    const [address, setAddress] = useState('')
    const [nameserver, setNameserver] = useState('')
    // The name last left, which the manager looks up: a domain's, or acme-dns's nameserver's.
    const [looked, setLooked] = useState<Record<string, string>>({})
    const kind = machine.kind
    const sited = kind === 'server' || kind === 'relay'
    const acmeDns = useQuery(machinesQuery).data?.some((x) => x.kind === 'utility') ?? false
    const field = (
        key: string,
        label: string,
        value: string,
        set: (v: string) => void,
        hint?: string,
        look?: boolean,
    ) => (
        <div className='k-field'>
            <label
                className='k-label'
                htmlFor={`${id}-${key}`}
            >
                {label}
            </label>
            <input
                id={`${id}-${key}`}
                className='k-input'
                value={value}
                spellCheck={false}
                onChange={(e) => set(e.target.value)}
                onBlur={look ? () => setLooked((l) => ({...l, [key]: value.trim().toLowerCase()})) : undefined}
            />
            {hint && <span className='k-hint'>{hint}</span>}
            {look && looked[key] && <Looked name={looked[key]} />}
        </div>
    )
    return (
        <DialogFrame
            open
            onOpenChange={onOpenChange}
            size='lg'
            title={m.installTitle(machine.name)}
            description={m.installDescription}
            note={m.ticketNoteShort}
            onSubmit={(e) => {
                e.preventDefault()
                const read = kind === 'server' ? parse(upstreams) : null
                if (read && 'problems' in read) {
                    setProblems(read.problems)
                    return
                }
                onTicket({
                    action: 'install',
                    domain: domain || null,
                    upstreams: upstreams || null,
                    address: address || null,
                    nameserver: nameserver || null,
                    cert_issuer: sited && acmeDns && issuer === 'acme-dns' ? issuer : null,
                })
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        onClick={() => onOpenChange(false)}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        loading={pending}
                    >
                        <Terminal className='k-icon k-icon--sm' />
                        {m.makeTicket}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <div className={cn('k-callout', machine.joined && 'mp-callout--warn')}>
                    <TriangleAlert className='k-icon' />
                    <span>{m.installWarning}</span>
                </div>
                {sited && field('domain', m.domain, domain, setDomain, m.domainHint, true)}
                {sited && acmeDns && (
                    <div className='k-field'>
                        <label
                            className='k-label'
                            htmlFor={`${id}-issuer`}
                        >
                            {m.certificate}
                        </label>
                        <div className='k-select-wrap'>
                            <select
                                id={`${id}-issuer`}
                                className='k-select'
                                value={issuer}
                                onChange={(e) => setIssuer(e.target.value as Issuer)}
                            >
                                {ISSUERS.map((i) => (
                                    <option
                                        key={i}
                                        value={i}
                                    >
                                        {m.issuers[i]}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown className='k-icon' />
                        </div>
                        {issuer === 'acme-dns' && <span className='k-hint'>{m.acmeDnsHint}</span>}
                    </div>
                )}
                {kind === 'server' && (
                    <UpstreamsField
                        value={upstreams}
                        onChange={setUpstreams}
                        problems={problems}
                        onProblems={setProblems}
                    />
                )}
                {kind === 'utility' && (
                    <>
                        {field('domain', m.zone, domain, setDomain, m.zoneHint)}
                        {field('address', m.address, address, setAddress, m.addressHint)}
                        {field('nameserver', m.nameserver, nameserver, setNameserver, m.nameserverHint, true)}
                    </>
                )}
                {kind === 'canary' && <p className='k-hint'>{m.nothingToAsk}</p>}
                <FormError error={error} />
            </div>
        </DialogFrame>
    )
}

/**
 * A name being installed as the manager's resolver answers it: its addresses, or why none yet, and where the manager
 * holds its parent's acme-dns registration, whether the parent's CNAME points at it.
 */
function Looked({name}: {name: string}) {
    const {data, error} = useQuery({
        queryKey: ['dns', name],
        queryFn: () => unwrap(api.GET('/api/dns', {params: {query: {name}}})),
        retry: false,
    })
    if (error || !data) return null
    return (
        <span className='k-hint'>
            <span className={data.addresses.length ? undefined : 'k-status--warn'}>
                {data.addresses.length
                    ? m.resolves(name, data.addresses.join(', '))
                    : m.unresolved(name, data.why ?? '')}
            </span>
            {data.parent && (
                <>
                    {' '}
                    <span className={data.cname === 'ok' ? undefined : 'k-status--warn'}>
                        {data.cname === 'ok' ? m.cnameOk(data.parent) : m.cnameNot(data.parent, data.cname ?? '')}
                    </span>
                </>
            )}
        </span>
    )
}
