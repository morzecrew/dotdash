import {
    Alert,
    AlertDescription,
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    Field,
    FieldHint,
    Input,
    Label,
    Spinner,
    Textarea,
    toast,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    ArrowUpCircle,
    ChevronDown,
    CircleCheck,
    Copy,
    Download,
    LogOut,
    Pencil,
    RefreshCw,
    Terminal,
    TextCursorInput,
    Trash2,
} from 'lucide-react'
import {useEffect, useId, useState, type ReactNode} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {CredentialField} from '@/shared/ui/CredentialField'
import {FormError} from '@/shared/ui/FormError'

import {
    cancelTicket,
    machineQuery,
    makeTicket,
    ticketCommand,
    ticketQuery,
    type Machine,
    type Ticket,
    type TicketRequest,
} from './api'
import {pollsEvery} from './health'
import {RenameDialog, SettingsDialog, useRemove} from './MachineEdit'
import type {Choices, Kind} from './MachineForm'

const t = en.ticket
const m = en.machine
const f = en.forms

type Issued = {name: string; action: TicketRequest['action']; ticket: Ticket}

/** Makes a ticket behind the step-up, and holds the one made for its dialog. */
export function useTickets() {
    const stepUp = useStepUp()
    const [issued, setIssued] = useState<Issued | null>(null)
    const make = useMutation({
        mutationFn: async ({name, body}: {name: string; body: TicketRequest}) => ({
            name,
            action: body.action,
            ticket: await stepUp(() => makeTicket(name, body)),
        }),
        onSuccess: setIssued,
    })
    return {make, issued, close: () => setIssued(null)}
}

function useNow() {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
    }, [])
    return now
}

/** Whether a ticket's machine has done what its action asks: joined with its facts in, or released. */
export const settled = (action: TicketRequest['action'], machine: Machine | undefined) =>
    action === 'release' ? machine !== undefined && !machine.joined : !!machine?.joined && machine.facts_at != null

/** The states after which a ticket's dialog stops polling it. */
const ENDED = new Set(['done', 'failed', 'expired', 'cancelled'])

/**
 * A ticket's one-liner, its expiry counting down and its warnings; then, while the operator runs it, the ticket and
 * the machine polled: the script's failure, as its post said, or the machine joined with its facts in (or released),
 * for Apply to show its diff. Cancel spends it unused.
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

function IssuedTicket({issued, onClose}: {issued: Issued; onClose: () => void}) {
    const id = useId()
    const now = useNow()
    const queryClient = useQueryClient()
    const [via, setVia] = useState(`ssh root@${issued.name} sh`)
    const ticket = useQuery({
        ...ticketQuery(issued.ticket.ref),
        refetchInterval: (q) => (ENDED.has(q.state.data?.state ?? '') ? false : 2000),
        retry: false,
    }).data
    const state = ticket?.state ?? 'open'
    const ended = state === 'failed' || state === 'expired' || state === 'cancelled'
    // A machine taken over is in the draft only once its script's output is in: 404 until then.
    const machine = useQuery({
        ...machineQuery(issued.name),
        enabled: !ended,
        refetchInterval: 3000,
        retry: false,
    }).data
    // An update is done once its script says so: the row shows the release at the manager's next round.
    const done = issued.action === 'update' ? state === 'done' : settled(issued.action, machine)
    useEffect(() => {
        if (done) void draftChanged(queryClient)
    }, [done, queryClient])
    const cancel = useMutation({
        mutationFn: () => cancelTicket(issued.ticket.ref),
        onSuccess: onClose,
        onError: notifyError,
    })
    const command = ticketCommand(issued.ticket.url, via || `ssh root@${issued.name} sh`)
    const left = Math.max(0, Math.round(issued.ticket.expires_at - now / 1000))
    return (
        <Dialog
            open
            onOpenChange={(open) => !open && onClose()}
        >
            <DialogContent size='lg'>
                <DialogHeader>
                    <DialogTitle>{t.title(t.actions[issued.action] ?? issued.action, issued.name)}</DialogTitle>
                    <DialogDescription>{t.description}</DialogDescription>
                </DialogHeader>
                <Field>
                    <Label htmlFor={`${id}-via`}>{t.via}</Label>
                    <Input
                        id={`${id}-via`}
                        className='font-mono text-xs'
                        value={via}
                        spellCheck={false}
                        autoComplete='off'
                        onChange={(e) => setVia(e.target.value)}
                    />
                    <FieldHint>{t.viaHint}</FieldHint>
                </Field>
                <pre
                    data-testid='ticket-command'
                    className='rounded-lg bg-(--mz-well) p-3 font-mono text-xs break-all whitespace-pre-wrap'
                >
                    {command}
                </pre>
                <div className='flex flex-wrap items-center justify-between gap-3'>
                    <span
                        className={`text-sm tabular-nums ${state === 'open' && left < 60 ? 'text-(--mz-warning-text)' : 'text-(--mz-text-dim)'}`}
                    >
                        {state === 'open' ? t.expiresIn(left) : state === 'running' ? t.running : null}
                    </span>
                    <Button
                        variant='secondary'
                        size='sm'
                        onClick={() =>
                            void navigator.clipboard.writeText(command).then(() => toast({title: en.common.copied}))
                        }
                    >
                        <Copy />
                        {en.common.copy}
                    </Button>
                </div>
                {issued.ticket.warnings.map((w) => (
                    <Alert
                        key={w}
                        tone='warning'
                    >
                        <AlertDescription>{w}</AlertDescription>
                    </Alert>
                ))}
                {state === 'failed' && (
                    <Alert tone='danger'>
                        <AlertDescription className='whitespace-pre-wrap'>
                            {ticket?.said ?? t.failed}
                            {'\n'}
                            {t.failedHint}
                        </AlertDescription>
                    </Alert>
                )}
                {state === 'expired' && (
                    <Alert tone='warning'>
                        <AlertDescription>{t.expired}</AlertDescription>
                    </Alert>
                )}
                {!ended && (
                    <div className='flex items-center gap-2 text-sm'>
                        {done ? (
                            <>
                                <CircleCheck className='size-4 text-(--mz-success-text)' />
                                {issued.action === 'release'
                                    ? t.released
                                    : issued.action === 'update'
                                      ? (ticket?.said ?? t.updated)
                                      : t.joined}
                            </>
                        ) : (
                            <>
                                <Spinner label={null} />
                                <span className='text-(--mz-text-dim)'>
                                    {issued.action === 'release'
                                        ? t.waitingRelease
                                        : issued.action === 'update'
                                          ? t.waitingUpdate
                                          : t.waiting}
                                </span>
                            </>
                        )}
                    </div>
                )}
                <DialogFooter>
                    {done && issued.action !== 'release' && issued.action !== 'update' && (
                        <Button asChild>
                            <Link to='/apply'>{t.openApply}</Link>
                        </Button>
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
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

const KINDS: Kind[] = ['server', 'relay', 'canary']

/** Takes over a machine set up by hand: its name, its kind, and what its kind needs to land. */
export function TakeOverDialog({choices}: {choices: Choices}) {
    const id = useId()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [kind, setKind] = useState<Kind>('server')
    const [group, setGroup] = useState('')
    const [watches, setWatches] = useState('')
    const [credentials, setCredentials] = useState('')
    const {make, issued, close} = useTickets()
    return (
        <>
            <Dialog
                open={open}
                onOpenChange={setOpen}
            >
                <DialogTrigger asChild>
                    <Button variant='secondary'>
                        <Download />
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
                                            {f.kinds[k]}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                        </div>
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
                        <CredentialField
                            label={f.credentials}
                            hint={f.credentialsHint}
                            value={credentials}
                            onChange={setCredentials}
                        />
                        <FormError error={make.error} />
                        <DialogFooter>
                            <Button
                                type='submit'
                                loading={make.isPending}
                            >
                                <Terminal />
                                {m.makeTicket}
                            </Button>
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
            <Button
                variant='ghost'
                size='icon-sm'
                aria-label={`${en.common.copy}: ${text}`}
                onClick={() => void navigator.clipboard.writeText(text).then(() => toast({title: en.common.copied}))}
            >
                <Copy />
            </Button>
        </div>
    )
}

export const SYNC_NOW = 'sudo morzer sync now'
export const SYNC_INTERVAL = 'sudo morzer config set sync.interval=2m'

type Action = 'settings' | 'install' | 'takeover' | 'update' | 'release' | 'sync' | 'rename' | 'remove'

/**
 * A machine's actions, each behind a dialog that says what it does: its settings, install (the only one that asks
 * for a domain and upstreams), take over again, apply now, release, and remove from the draft. Install stands out
 * for a machine not joined yet.
 */
export function MachineActions({machine}: {machine: Machine}) {
    const [open, setOpen] = useState<Action | null>(null)
    const {make, issued, close} = useTickets()
    const remove = useRemove(machine.name)
    const ticket = (body: TicketRequest) =>
        make.mutate({name: machine.name, body}, {onSuccess: () => setOpen(null), onError: notifyError})
    const shut = (o: boolean) => !o && setOpen(null)
    const client = machine.kind === 'client'
    // The release its channel staged and its update timer left: one that doesn't install by itself.
    const staged =
        machine.joined && !client && machine.staged && machine.staged !== machine.release ? machine.staged : null
    return (
        <>
            {!machine.joined && !client && (
                <Button onClick={() => setOpen('install')}>
                    <Terminal />
                    {m.install}
                </Button>
            )}
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                    <Button variant='secondary'>
                        {m.actions}
                        <ChevronDown />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end'>
                    {!client && (
                        <DropdownMenuItem onSelect={() => setOpen('settings')}>
                            <Pencil />
                            {m.editSettings}…
                        </DropdownMenuItem>
                    )}
                    {!client && <DropdownMenuSeparator />}
                    {!client && (
                        <DropdownMenuItem onSelect={() => setOpen('install')}>
                            <Terminal />
                            {m.install}…
                        </DropdownMenuItem>
                    )}
                    {machine.joined && !client && (
                        <DropdownMenuItem onSelect={() => setOpen('takeover')}>
                            <Download />
                            {m.takeOverAgain}…
                        </DropdownMenuItem>
                    )}
                    {staged && (
                        <DropdownMenuItem onSelect={() => setOpen('update')}>
                            <ArrowUpCircle />
                            {m.updateTo(staged)}…
                        </DropdownMenuItem>
                    )}
                    {machine.joined && (
                        <DropdownMenuItem onSelect={() => setOpen('sync')}>
                            <RefreshCw />
                            {m.syncNow}…
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => setOpen('rename')}>
                        <TextCursorInput />
                        {m.rename}…
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    {machine.joined && (
                        <DropdownMenuItem
                            variant='destructive'
                            onSelect={() => setOpen('release')}
                        >
                            <LogOut />
                            {m.release}…
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                        variant='destructive'
                        onSelect={() => setOpen('remove')}
                    >
                        <Trash2 />
                        {m.remove}…
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            {/* Mounted while open: the upstreams typed, credentials, go with it. */}
            {open === 'install' && (
                <InstallDialog
                    machine={machine}
                    onOpenChange={shut}
                    pending={make.isPending}
                    onTicket={ticket}
                />
            )}
            <Ask
                open={open === 'takeover'}
                onOpenChange={shut}
                title={`${m.takeOverAgain}: ${machine.name}`}
                description={m.takeOverAgainDescription}
                action={m.makeTicket}
                tone='primary'
                onConfirm={() => ticket({action: 'takeover'})}
            />
            <Ask
                open={open === 'update'}
                onOpenChange={shut}
                title={m.updateTitle(machine.name, staged ?? '')}
                description={m.updateDescription}
                action={m.makeTicket}
                tone='primary'
                onConfirm={() => staged && ticket({action: 'update', version: staged})}
            />
            <Ask
                open={open === 'release'}
                onOpenChange={shut}
                title={m.releaseTitle(machine.name)}
                description={m.releaseDescription}
                action={m.releaseAction}
                onConfirm={() => ticket({action: 'release'})}
            />
            <Ask
                open={open === 'remove'}
                onOpenChange={shut}
                title={m.removeTitle(machine.name)}
                description={m.removeDescription}
                action={m.remove}
                onConfirm={() => remove.mutate(undefined, {onError: notifyError})}
            />
            {open === 'rename' && (
                <RenameDialog
                    machine={machine}
                    onOpenChange={shut}
                />
            )}
            {open === 'settings' && (
                <SettingsDialog
                    machine={machine}
                    onOpenChange={shut}
                />
            )}
            <Dialog
                open={open === 'sync'}
                onOpenChange={shut}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{m.syncNowTitle(machine.name)}</DialogTitle>
                        <DialogDescription>{m.syncNowDescription(pollsEvery(machine))}</DialogDescription>
                    </DialogHeader>
                    <Command text={SYNC_NOW} />
                    <p className='text-sm text-(--mz-text-dim)'>{m.syncFaster}</p>
                    <Command text={SYNC_INTERVAL} />
                </DialogContent>
            </Dialog>
            <TicketDialog
                issued={issued}
                onClose={close}
            />
        </>
    )
}

/** An action asked once more, opened from a menu: what Confirm is, without its own trigger. */
function Ask({
    open,
    onOpenChange,
    title,
    description,
    action,
    onConfirm,
    tone = 'danger',
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    title: string
    description: ReactNode
    action: string
    onConfirm: () => void
    tone?: 'danger' | 'primary'
}) {
    return (
        <AlertDialog
            open={open}
            onOpenChange={onOpenChange}
        >
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                <p className='text-xs text-(--mz-text-dim)'>{m.ticketNote}</p>
                <AlertDialogFooter>
                    <AlertDialogCancel>{en.common.cancel}</AlertDialogCancel>
                    <AlertDialogAction
                        tone={tone}
                        onClick={onConfirm}
                    >
                        {action}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}

/** Install: the one ticket that asks for a domain and upstreams, which go into its script alone. */
function InstallDialog({
    machine,
    onOpenChange,
    pending,
    onTicket,
}: {
    machine: Machine
    onOpenChange: (open: boolean) => void
    pending: boolean
    onTicket: (body: TicketRequest) => void
}) {
    const id = useId()
    const [domain, setDomain] = useState('')
    const [site, setSite] = useState('')
    const [entryHost, setEntryHost] = useState('')
    const [upstreams, setUpstreams] = useState('')
    const kind = machine.kind
    const field = (key: string, label: string, value: string, set: (v: string) => void, hint?: string) => (
        <Field>
            <Label htmlFor={`${id}-${key}`}>{label}</Label>
            <Input
                id={`${id}-${key}`}
                value={value}
                onChange={(e) => set(e.target.value)}
            />
            {hint && <FieldHint>{hint}</FieldHint>}
        </Field>
    )
    return (
        <Dialog
            open
            onOpenChange={onOpenChange}
        >
            <DialogContent size='lg'>
                <DialogHeader>
                    <DialogTitle>{m.installTitle(machine.name)}</DialogTitle>
                    <DialogDescription>{m.installDescription}</DialogDescription>
                </DialogHeader>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        onTicket({
                            action: 'install',
                            domain: domain || null,
                            site: site || null,
                            entry_host: entryHost || null,
                            upstreams: upstreams || null,
                        })
                    }}
                >
                    <Alert tone={machine.joined ? 'warning' : 'info'}>
                        <AlertDescription>{m.installWarning}</AlertDescription>
                    </Alert>
                    {kind === 'server' && field('domain', m.domain, domain, setDomain, m.domainHint)}
                    {kind === 'relay' && (
                        <div className='grid gap-4 sm:grid-cols-3'>
                            {field('domain', m.domain, domain, setDomain, m.domainHint)}
                            {field('site', m.site, site, setSite, m.siteHint)}
                            {field('entry', m.entryHost, entryHost, setEntryHost, m.entryHostHint)}
                        </div>
                    )}
                    {kind === 'server' && (
                        <Field>
                            <Label htmlFor={`${id}-upstreams`}>{m.upstreams}</Label>
                            <Textarea
                                id={`${id}-upstreams`}
                                className='font-mono text-xs'
                                rows={3}
                                value={upstreams}
                                spellCheck={false}
                                onChange={(e) => setUpstreams(e.target.value)}
                            />
                            <FieldHint>{m.upstreamsHint}</FieldHint>
                        </Field>
                    )}
                    {kind === 'canary' && <p className='text-sm text-(--mz-text-dim)'>{m.nothingToAsk}</p>}
                    <p className='text-xs text-(--mz-text-dim)'>{m.ticketNote}</p>
                    <DialogFooter>
                        <Button
                            type='submit'
                            loading={pending}
                        >
                            <Terminal />
                            {m.makeTicket}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
