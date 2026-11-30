import {
    Alert,
    AlertDescription,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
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
import {CircleCheck, Copy, Download, LogOut, Terminal} from 'lucide-react'
import {useEffect, useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {CredentialField} from '@/shared/ui/CredentialField'
import {FormError} from '@/shared/ui/FormError'

import {machineQuery, makeTicket, type Machine, type Ticket, type TicketRequest} from './api'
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

/**
 * A ticket's one-liner, its expiry counting down and its warnings; then, while the operator runs it, the machine
 * polled until it has joined and its facts are in (or it is released), for Apply to show its diff.
 */
export function TicketDialog({issued, onClose}: {issued: Issued | null; onClose: () => void}) {
    const now = useNow()
    const queryClient = useQueryClient()
    // A machine taken over is in the draft only once its script's output is in: 404 until then.
    const machine = useQuery({
        ...machineQuery(issued?.name ?? ''),
        enabled: issued !== null,
        refetchInterval: 3000,
        retry: false,
    }).data
    const done = issued !== null && settled(issued.action, machine)
    useEffect(() => {
        if (done) void draftChanged(queryClient)
    }, [done, queryClient])
    if (!issued) return null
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
                <pre
                    data-testid='ticket-command'
                    className='rounded-lg bg-(--mz-well) p-3 font-mono text-xs break-all whitespace-pre-wrap'
                >
                    {issued.ticket.command}
                </pre>
                <div className='flex flex-wrap items-center justify-between gap-3'>
                    <span
                        className={`text-sm tabular-nums ${left < 60 ? 'text-(--mz-warning-text)' : 'text-(--mz-text-dim)'}`}
                    >
                        {t.expiresIn(left)}
                    </span>
                    <Button
                        variant='secondary'
                        size='sm'
                        onClick={() =>
                            void navigator.clipboard
                                .writeText(issued.ticket.command)
                                .then(() => toast({title: en.common.copied}))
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
                <div className='flex items-center gap-2 text-sm'>
                    {done ? (
                        <>
                            <CircleCheck className='size-4 text-(--mz-success-text)' />
                            {issued.action === 'release' ? t.released : t.joined}
                        </>
                    ) : (
                        <>
                            <Spinner label={null} />
                            <span className='text-(--mz-text-dim)'>
                                {issued.action === 'release' ? t.waitingRelease : t.waiting}
                            </span>
                        </>
                    )}
                </div>
                <DialogFooter>
                    {done && issued.action !== 'release' && (
                        <Button asChild>
                            <Link to='/apply'>{t.openApply}</Link>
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

/** A machine's tickets: install (with what its kind needs), take over, or release once joined. */
export function TicketsCard({machine}: {machine: Machine}) {
    const id = useId()
    const [domain, setDomain] = useState('')
    const [site, setSite] = useState('')
    const [entryHost, setEntryHost] = useState('')
    const [upstreams, setUpstreams] = useState('')
    const {make, issued, close} = useTickets()
    const ticket = (body: TicketRequest) => make.mutate({name: machine.name, body}, {onError: notifyError})
    const kind = machine.kind
    return (
        <Card>
            <CardHeader>
                <CardTitle>{m.tickets}</CardTitle>
                <CardDescription>{m.ticketsDescription}</CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-5'>
                <form
                    className='flex flex-col gap-3'
                    onSubmit={(e) => {
                        e.preventDefault()
                        ticket({
                            action: 'install',
                            domain: domain || null,
                            site: site || null,
                            entry_host: entryHost || null,
                            upstreams: upstreams || null,
                        })
                    }}
                >
                    {(kind === 'server' || kind === 'relay') && (
                        <div className='grid gap-4 sm:grid-cols-3'>
                            <Field>
                                <Label htmlFor={`${id}-domain`}>{m.domain}</Label>
                                <Input
                                    id={`${id}-domain`}
                                    value={domain}
                                    onChange={(e) => setDomain(e.target.value)}
                                />
                                <FieldHint>{m.domainHint}</FieldHint>
                            </Field>
                            {kind === 'relay' && (
                                <>
                                    <Field>
                                        <Label htmlFor={`${id}-site`}>{m.site}</Label>
                                        <Input
                                            id={`${id}-site`}
                                            value={site}
                                            onChange={(e) => setSite(e.target.value)}
                                        />
                                    </Field>
                                    <Field>
                                        <Label htmlFor={`${id}-entry`}>{m.entryHost}</Label>
                                        <Input
                                            id={`${id}-entry`}
                                            value={entryHost}
                                            onChange={(e) => setEntryHost(e.target.value)}
                                        />
                                    </Field>
                                </>
                            )}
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
                    <div className='flex flex-wrap items-center gap-3'>
                        <Button
                            type='submit'
                            loading={make.isPending && make.variables.body.action === 'install'}
                        >
                            <Terminal />
                            {m.install}
                        </Button>
                        <span className='text-xs text-(--mz-text-dim)'>{m.installHint}</span>
                    </div>
                </form>
                <div className='flex flex-wrap items-center gap-3'>
                    <Button
                        variant='secondary'
                        loading={make.isPending && make.variables.body.action === 'takeover'}
                        onClick={() => ticket({action: 'takeover'})}
                    >
                        <Download />
                        {m.takeOver}
                    </Button>
                    {machine.joined && (
                        <Button
                            variant='ghost'
                            tone='danger'
                            loading={make.isPending && make.variables.body.action === 'release'}
                            onClick={() => ticket({action: 'release'})}
                        >
                            <LogOut />
                            {m.release}
                        </Button>
                    )}
                </div>
            </CardContent>
            <TicketDialog
                issued={issued}
                onClose={close}
            />
        </Card>
    )
}
