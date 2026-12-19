import {
    Button,
    cn,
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
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {Download, Info, Pencil, Plus} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {groupsQuery, poolsQuery} from '@/features/devices/api'
import {CheckChoice, CheckList} from '@/features/devices/Choices'
import {draftChanged, networkQuery} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {SLOW_MS} from '@/shared/slow'
import {Button as KitButton} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'
import {FormError} from '@/shared/ui/FormError'
import {FormField} from '@/shared/ui/FormField'
import {SecretField} from '@/shared/ui/SecretField'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'
import {toast, ToastUndo} from '@/shared/ui/Toast'

import {
    addMachine,
    editMachine,
    machinesQuery,
    removeMachine,
    renameMachine,
    shownName,
    type Machine,
    type Settings,
} from './api'
import {
    blank,
    changedParts,
    likeSettings,
    MachineForm,
    nextName,
    type Choices,
    type Kind,
    type Part,
} from './MachineForm'

const m = en.machine
const f = en.forms

/** What a machine's settings can name: the draft's groups, its relays but the one edited (except), what a canary may
 * watch, and its pools. */
export function useChoices(except?: string): Choices {
    const groups = useQuery(groupsQuery).data ?? []
    const machines = useQuery(machinesQuery).data ?? []
    const pools = useQuery(poolsQuery).data ?? {}
    return {
        groups: groups.map((g) => g.name),
        relays: machines.filter((x) => x.kind === 'relay' && x.name !== except).map((x) => x.name),
        watchable: machines.filter((x) => x.kind === 'server' || x.kind === 'relay').map((x) => x.name),
        pools: Object.keys(pools),
    }
}

/** Refreshes what a machine edit changes: the draft's reads and the machines. */
export async function machinesChanged(queryClient: ReturnType<typeof useQueryClient>) {
    await Promise.all([draftChanged(queryClient), queryClient.invalidateQueries({queryKey: ['machines']})])
}

const KINDS: Kind[] = ['server', 'relay', 'canary', 'utility']

/**
 * A new machine for the draft, by kind, then its page, where its install ticket is. like: a server or relay to start
 * from (likeSettings), under the next free name, open from the start, mounted while open; its line says what came from
 * it and what to fill in. onTakeOver: Take over instead, for one set up by hand already, which closes it and hands
 * the name, kind, a server's group and the credential typed to the page's Take over dialog (useTakeOverInstead).
 */
export function AddMachineDialog({
    like,
    onClose,
    onTakeOver,
}: {
    like?: Machine
    onClose?: () => void
    onTakeOver?: (name: string, kind: Kind, group: string, credentials: string) => void
}) {
    const id = useId()
    const names = (useQuery(machinesQuery).data ?? []).map((x) => x.name)
    const [open, setOpen] = useState(!!like)
    const [name, setName] = useState(() => (like ? nextName(like.name, names) : ''))
    const [settings, setSettings] = useState<Settings>(() => (like ? likeSettings(like) : blank('server')))
    const [credentials, setCredentials] = useState('')
    const choices = useChoices()
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    const shut = (o: boolean) => {
        setOpen(o)
        if (!o) onClose?.()
    }
    const add = useMutation({
        mutationFn: () => addMachine(name.trim(), settings, credentials || undefined),
        onSuccess: async (made) => {
            await machinesChanged(queryClient)
            toast({title: m.added(made.name), tone: 'success'})
            shut(false)
            await navigate({to: '/machines/$name', params: {name: made.name}})
        },
    })
    const kind = like && (f.kinds[like.kind] ?? like.kind).toLowerCase()
    const check = checkName(name.trim(), settings.kind, names)
    const invalid = name.trim() !== '' && !check.ok
    return (
        <Dialog
            open={open}
            onOpenChange={shut}
        >
            {!like && (
                <DialogTrigger asChild>
                    <KitButton variant='primary'>
                        <Plus className='k-icon' />
                        {m.add}
                    </KitButton>
                </DialogTrigger>
            )}
            <DialogContent size='lg'>
                <DialogHeader>
                    <DialogTitle>{like ? m.addLike(kind ?? '', like.name) : m.add}</DialogTitle>
                    <DialogDescription>
                        {like
                            ? m.likeCopied(like.kind, like.name, 'release' in like.settings && !!like.settings.release)
                            : m.addDescription}
                    </DialogDescription>
                </DialogHeader>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        add.mutate()
                    }}
                >
                    <SegmentedControl
                        aria-label={f.kind}
                        className='k-seg--full'
                        value={settings.kind as Kind}
                        onChange={(k) => setSettings(blank(k, choices.watchable[0]))}
                        options={KINDS.map((k) => ({value: k, label: f.choices[k] ?? f.kinds[k]}))}
                    />
                    <Field>
                        <Label htmlFor={`${id}-name`}>{f.name}</Label>
                        <Input
                            id={`${id}-name`}
                            value={name}
                            required
                            autoFocus
                            aria-invalid={invalid || undefined}
                            aria-describedby={`${id}-name-hint`}
                            onChange={(e) => setName(e.target.value)}
                        />
                        <FieldHint
                            id={`${id}-name-hint`}
                            className={invalid ? 'k-error' : undefined}
                        >
                            {invalid ? check.hint : m.renaming.rules(settings.kind === 'relay' ? 24 : 32)}
                        </FieldHint>
                    </Field>
                    <MachineForm
                        value={settings}
                        onChange={setSettings}
                        choices={choices}
                    />
                    <SecretField
                        multiline
                        label={f.credentials}
                        hint={f.credentialsHint}
                        kept={false}
                        value={credentials}
                        onChange={setCredentials}
                    />
                    <FormError error={add.error} />
                    <DialogFooter>
                        {onTakeOver && (
                            <Button
                                type='button'
                                variant='secondary'
                                onClick={() => {
                                    shut(false)
                                    onTakeOver(
                                        name.trim(),
                                        settings.kind as Kind,
                                        (settings.kind === 'server' && settings.group) || '',
                                        credentials,
                                    )
                                }}
                            >
                                <Download />
                                {m.takeOverInstead}…
                            </Button>
                        )}
                        <Button
                            type='submit'
                            disabled={!check.ok}
                            loading={add.isPending}
                        >
                            {m.add}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

/**
 * A machine's name, settings and own credential: the name at once, outside the draft, then the rest into the draft.
 * A relay's many fields sit under side tabs, a tab with something changed marked; a server's and a canary's in one
 * scroll; a client machine's name alone. Mounted while open, so each edit starts afresh.
 */
export function SettingsDialog({machine, onOpenChange}: {machine: Machine; onOpenChange: (open: boolean) => void}) {
    const [edited, setEdited] = useState<Settings | null>(null)
    const [credentials, setCredentials] = useState('')
    const [tab, setTab] = useState<Part>('general')
    const choices = useChoices(machine.name)
    const queryClient = useQueryClient()
    const name = useRename(machine)
    const relay = machine.kind === 'relay'
    const client = machine.kind === 'client'
    // A cover app has its release alone: its name is never shown, its credential is its host's.
    const parts: Part[] = client
        ? []
        : machine.kind === 'app'
          ? ['release']
          : ['general', ...(relay ? (['links'] as const) : []), 'release', 'credential']
    const changed = changedParts(machine.settings, edited, credentials)
    const lines = useSlowLines(machine, edited)
    const edits = changed.size > 0 || lines.changed
    const ready = (edits || name.renaming) && lines.valid && name.ok
    const save = useMutation({
        mutationFn: async () => {
            const renamed = name.renaming ? await renameMachine(machine.name, name.body) : null
            try {
                if (edits)
                    await editMachine(renamed?.name ?? machine.name, {
                        settings: edited ?? undefined,
                        credentials: credentials || undefined,
                        slow: lines.changed ? lines.value : undefined,
                    })
            } catch (error) {
                if (!renamed) throw error
                // The rename stood: its new page opens these settings afresh, and this toast says why they didn't save.
                notifyError(error)
                return {renamed, failed: true}
            }
            return {renamed, failed: false}
        },
        onSuccess: async ({renamed, failed}) => {
            if (!failed) onOpenChange(false)
            const saved = edits && !failed ? (edited || credentials ? m.saved : en.common.saved) : null
            if (renamed) return name.moved(renamed, saved)
            await machinesChanged(queryClient)
            toast({title: saved ?? en.common.saved, tone: 'success'})
        },
    })
    const drop = useMutation({
        mutationFn: () => editMachine(machine.name, {credentials: ''}),
        onSuccess: async () => {
            await machinesChanged(queryClient)
            toast({title: m.saved, tone: 'success'})
            onOpenChange(false)
        },
        onError: notifyError,
    })
    const form = (p: Part) => (
        <MachineForm
            value={edited ?? machine.settings}
            onChange={setEdited}
            choices={choices}
            staged={machine.staged}
            part={p}
            cdnOnly={machine.relay?.cdns?.length ? !!machine.relay.cdn_only : undefined}
            entries={machine.relay?.facts ? machine.relay.entries : undefined}
        />
    )
    const part = (p: Part) =>
        p === 'credential' ? (
            <SecretField
                multiline
                label={f.credentials}
                hint={f.credentialsHint}
                kept={machine.own_credentials}
                value={credentials}
                onChange={setCredentials}
                onDrop={() => drop.mutate()}
                dropLabel={f.dropCredentials}
            />
        ) : p === 'general' ? (
            <div className='k-fields'>
                {name.field}
                {form(p)}
            </div>
        ) : (
            form(p)
        )
    return (
        <DialogFrame
            open
            onOpenChange={onOpenChange}
            size={relay ? 'lg' : 'md'}
            title={m.editTitle(shownName(machine))}
            note={client ? m.nameNote : m.settingsNote}
            tabs={
                relay
                    ? {
                          items: parts.map((p) => ({
                              value: p,
                              label: m.parts[p],
                              mark: changed.has(p) || (p === 'general' && name.renaming),
                          })),
                          value: tab,
                          onChange: setTab,
                      }
                    : undefined
            }
            onSubmit={(e) => {
                e.preventDefault()
                if (ready) save.mutate()
            }}
            footer={
                <>
                    <KitButton
                        variant='ghost'
                        onClick={() => onOpenChange(false)}
                    >
                        {en.common.cancel}
                    </KitButton>
                    <KitButton
                        type='submit'
                        variant='primary'
                        disabled={!ready}
                        loading={save.isPending}
                    >
                        {en.common.save}
                    </KitButton>
                </>
            }
        >
            <div className='flex min-h-72 flex-col gap-4'>
                {client
                    ? name.field
                    : relay
                      ? part(tab)
                      : parts.flatMap((p) => [
                            <section
                                key={p}
                                className='k-form-section'
                                aria-label={m.parts[p]}
                            >
                                <h3 className='k-form-section__title'>{m.parts[p]}</h3>
                                {part(p)}
                            </section>,
                            p === 'general' && lines.field,
                        ])}
                <FormError error={save.error} />
            </div>
        </DialogFrame>
    )
}

/**
 * A canary's own slow line for each target it watches, where latency to it differs from the rest: an empty one takes
 * the default. The manager's own, saved at once with the dialog, outside the draft; read by this UI alone.
 */
function useSlowLines(machine: Machine, edited: Settings | null) {
    const id = useId()
    const network = useQuery(networkQuery).data
    const [typed, setTyped] = useState<Record<string, string>>({})
    const settings = edited ?? machine.settings
    const watches = settings.kind === 'canary' ? (settings.watches ?? []) : []
    const fallback = network?.slow_ms ?? SLOW_MS
    const own = network?.slow_lines?.[machine.name] ?? {}
    const text = (w: string) => typed[w] ?? (own[w] != null ? String(own[w]) : '')
    const ok = (t: string) => t === '' || (Number.isInteger(Number(t)) && Number(t) >= 50 && Number(t) <= 5000)
    const value = Object.fromEntries(watches.filter((w) => text(w) !== '').map((w) => [w, Number(text(w))]))
    const kept = Object.fromEntries(watches.filter((w) => own[w] != null).map((w) => [w, own[w]]))
    const field = watches.length > 0 && (
        <section
            key='slow'
            className='k-form-section'
            aria-label={m.slowLines}
        >
            <h3 className='k-form-section__title'>{m.slowLines}</h3>
            <p className='k-hint'>{m.slowLinesLine(fallback)}</p>
            <div>
                {watches.map((w) => (
                    <FormField
                        key={w}
                        row
                        label={w}
                        htmlFor={`${id}-${w}`}
                        changed={text(w) !== (own[w] != null ? String(own[w]) : '')}
                        error={!ok(text(w)) && m.slowLinesInvalid}
                    >
                        <span className='st-num'>
                            <input
                                id={`${id}-${w}`}
                                className='k-input'
                                type='number'
                                min={50}
                                max={5000}
                                step={10}
                                placeholder={String(fallback)}
                                value={text(w)}
                                aria-label={m.slowLineFor(w)}
                                aria-invalid={!ok(text(w))}
                                onChange={(e) => setTyped({...typed, [w]: e.target.value})}
                            />
                            <span className='k-unit'>ms</span>
                        </span>
                    </FormField>
                ))}
            </div>
        </section>
    )
    return {
        field,
        value,
        valid: watches.every((w) => ok(text(w))),
        changed: JSON.stringify(value) !== JSON.stringify(kept),
    }
}

/** Remove from the draft, then back to the list. */
export function useRemove(name: string) {
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    return useMutation({
        mutationFn: () => removeMachine(name),
        onSuccess: async () => {
            await navigate({to: '/machines'})
            await machinesChanged(queryClient)
            toast({title: m.removed(name)})
        },
    })
}

/** A machine's name, as the roster takes it: a relay's at most 24, as its devices' link titles carry it. */
const NAME = /^[a-z0-9][a-z0-9-]*$/

/** Whether a machine may take a name, and the line under the field that says why, checked as it is typed. */
export function checkRename(name: string, machine: Machine, names: string[]): {ok: boolean; hint: string} {
    if (name === machine.name) return {ok: false, hint: m.renaming.same}
    return checkName(name, machine.kind, names)
}

/**
 * A new name, as it is typed: its pattern, its length (a relay's at most 24, its id on the servers), and free of every
 * machine either copy has, one removed in the draft too, as the service refuses it.
 */
export function checkName(name: string, kind: string, names: string[]): {ok: boolean; hint: string} {
    const most = kind === 'relay' ? 24 : 32
    if (!NAME.test(name)) return {ok: false, hint: m.renaming.pattern}
    if (name.length > most) return {ok: false, hint: m.renaming.long(most)}
    if (names.includes(name)) return {ok: false, hint: m.renaming.taken(name)}
    return {ok: true, hint: m.renaming.free}
}

type Renamed = Awaited<ReturnType<typeof renameMachine>>

/**
 * Settings' Name, at its top: checked as it is typed, and once changed, what a rename keeps and a relay's opt-in to its
 * devices' links. Saved at once, outside the draft, so moved() opens its new page with a toast whose Undo renames it
 * back as it was.
 */
function useRename(machine: Machine) {
    const id = useId()
    const [name, setName] = useState(machine.name)
    const [links, setLinks] = useState(false)
    const names = (useQuery(machinesQuery).data ?? []).map((x) => x.name)
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    const check = checkRename(name, machine, names)
    const typed = name !== machine.name
    const to = async (now: string) => {
        await navigate({to: '/machines/$name', params: {name: now}})
        await machinesChanged(queryClient)
    }
    const moved = async ({name: now, undo}: Renamed, saved: string | null) => {
        await to(now)
        toast({
            title: m.renamed(now),
            description: saved ?? undefined,
            icon: Pencil,
            action: (
                <ToastUndo
                    onUndo={() =>
                        void renameMachine(now, undo)
                            .then(() => to(undo.name))
                            .then(() => toast({title: m.renamed(undo.name), icon: Pencil}), notifyError)
                    }
                />
            ),
        })
    }
    const field = (
        <div className='k-fields'>
            <div className={cn('k-field', typed && !check.ok && 'is-invalid')}>
                <label
                    className='k-label'
                    htmlFor={`${id}-name`}
                >
                    {f.name}
                </label>
                <input
                    id={`${id}-name`}
                    className='k-input'
                    value={name}
                    required
                    spellCheck={false}
                    autoComplete='off'
                    aria-invalid={typed && !check.ok}
                    aria-describedby={`${id}-hint`}
                    onChange={(e) => setName(e.target.value.toLowerCase())}
                />
                <span
                    id={`${id}-hint`}
                    className={typed && !check.ok ? 'k-error' : 'k-hint'}
                    aria-live='polite'
                >
                    {typed ? check.hint : m.renaming.rules(machine.kind === 'relay' ? 24 : 32)}
                </span>
            </div>
            {typed && (
                <p className='k-callout'>
                    <Info className='k-icon' />
                    <span>{m.renameKeeps(machine.folder ?? machine.name)}</span>
                </p>
            )}
            {typed && machine.kind === 'relay' && (
                <CheckList label={m.renameLinks}>
                    <CheckChoice
                        checked={links}
                        onChange={setLinks}
                        label={m.renameLinks}
                        hint={m.renameLinksHint(machine.link_name ?? machine.name)}
                    />
                </CheckList>
            )}
        </div>
    )
    return {field, renaming: typed && check.ok, ok: !typed || check.ok, body: {name, links}, moved}
}
