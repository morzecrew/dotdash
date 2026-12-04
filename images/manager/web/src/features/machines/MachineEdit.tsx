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
import {Pencil, Plus} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {groupsQuery, poolHostsQuery, poolsQuery} from '@/features/devices/api'
import {CheckChoice, CheckList} from '@/features/devices/Choices'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {Button as KitButton} from '@/shared/ui/Button'
import {CredentialField} from '@/shared/ui/CredentialField'
import {DialogFrame} from '@/shared/ui/Dialog'
import {FormError} from '@/shared/ui/FormError'
import {toast, ToastUndo} from '@/shared/ui/Toast'

import {addMachine, editMachine, machinesQuery, removeMachine, renameMachine, type Machine, type Settings} from './api'
import {blank, changedParts, MachineForm, type Choices, type Kind, type Part} from './MachineForm'

const m = en.machine
const f = en.forms

/**
 * What a machine's settings can name: the draft's groups, its relays, what a canary may watch, and its pools; and the
 * CDNs in front of the machine edited (except), by host.
 */
export function useChoices(except?: string): Choices {
    const groups = useQuery(groupsQuery).data ?? []
    const machines = useQuery(machinesQuery).data ?? []
    const pools = useQuery(poolsQuery).data ?? {}
    const hosts = useQuery({...poolHostsQuery, enabled: !!except}).data ?? []
    return {
        groups: groups.map((g) => g.name),
        relays: machines.filter((x) => x.kind === 'relay' && x.name !== except).map((x) => x.name),
        watchable: machines.filter((x) => x.kind === 'server' || x.kind === 'relay').map((x) => x.name),
        pools: Object.keys(pools),
        fronts: hosts.filter((h) => h.kind === 'cdn' && h.of === except).map((h) => h.host),
    }
}

/** Refreshes what a machine edit changes: the draft's reads and the machines. */
export async function machinesChanged(queryClient: ReturnType<typeof useQueryClient>) {
    await Promise.all([draftChanged(queryClient), queryClient.invalidateQueries({queryKey: ['machines']})])
}

const KINDS: Kind[] = ['server', 'relay', 'canary']

/** A new machine for the draft, by kind, then its page, where its install ticket is. */
export function AddMachineDialog() {
    const id = useId()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [settings, setSettings] = useState<Settings>(blank('server'))
    const [credentials, setCredentials] = useState('')
    const choices = useChoices()
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    const add = useMutation({
        mutationFn: () => addMachine(name.trim(), settings, credentials || undefined),
        onSuccess: async (made) => {
            await machinesChanged(queryClient)
            toast({title: m.added(made.name), tone: 'success'})
            setOpen(false)
            await navigate({to: '/machines/$name', params: {name: made.name}})
        },
    })
    return (
        <Dialog
            open={open}
            onOpenChange={setOpen}
        >
            <DialogTrigger asChild>
                <KitButton variant='primary'>
                    <Plus className='k-icon' />
                    {m.add}
                </KitButton>
            </DialogTrigger>
            <DialogContent size='lg'>
                <DialogHeader>
                    <DialogTitle>{m.add}</DialogTitle>
                    <DialogDescription>{m.addDescription}</DialogDescription>
                </DialogHeader>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        add.mutate()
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
                                value={settings.kind}
                                onChange={(e) => setSettings(blank(e.target.value as Kind, choices.watchable[0]))}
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
                    <MachineForm
                        value={settings}
                        onChange={setSettings}
                        choices={choices}
                    />
                    <CredentialField
                        label={f.credentials}
                        hint={f.credentialsHint}
                        value={credentials}
                        onChange={setCredentials}
                    />
                    <FormError error={add.error} />
                    <DialogFooter>
                        <Button
                            type='submit'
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
 * A machine's settings and own credential, edited into the draft. A relay's many fields sit under side tabs, a tab
 * with something changed marked; a server's and a canary's in one scroll. Mounted while open, so each edit starts
 * afresh.
 */
export function SettingsDialog({machine, onOpenChange}: {machine: Machine; onOpenChange: (open: boolean) => void}) {
    const [edited, setEdited] = useState<Settings | null>(null)
    const [credentials, setCredentials] = useState('')
    const [tab, setTab] = useState<Part>('general')
    const choices = useChoices(machine.name)
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: (body: {settings?: Settings; credentials?: string}) => editMachine(machine.name, body),
        onSuccess: async () => {
            await machinesChanged(queryClient)
            toast({title: m.saved, tone: 'success'})
            onOpenChange(false)
        },
    })
    const relay = machine.kind === 'relay'
    const parts: Part[] = ['general', ...(relay ? (['links'] as const) : []), 'release', 'credential']
    const changed = changedParts(machine.settings, edited, credentials)
    const part = (p: Part) =>
        p === 'credential' ? (
            <CredentialField
                label={f.credentials}
                hint={f.credentialsHint}
                kept={machine.own_credentials}
                keptHint={f.credentialsKept}
                value={credentials}
                onChange={setCredentials}
                onDrop={() => save.mutate({credentials: ''})}
                dropLabel={f.dropCredentials}
            />
        ) : (
            <MachineForm
                value={edited ?? machine.settings}
                onChange={setEdited}
                choices={choices}
                staged={machine.staged}
                part={p}
            />
        )
    return (
        <DialogFrame
            open
            onOpenChange={onOpenChange}
            size={relay ? 'lg' : 'md'}
            title={m.editTitle(machine.name)}
            note={m.toDraft}
            tabs={
                relay
                    ? {
                          items: parts.map((p) => ({value: p, label: m.parts[p], mark: changed.has(p)})),
                          value: tab,
                          onChange: setTab,
                      }
                    : undefined
            }
            onSubmit={(e) => {
                e.preventDefault()
                save.mutate({settings: edited ?? undefined, credentials: credentials || undefined})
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
                        disabled={!changed.size}
                        loading={save.isPending}
                    >
                        {en.common.save}
                    </KitButton>
                </>
            }
        >
            <div className='flex min-h-72 flex-col gap-4'>
                {relay
                    ? part(tab)
                    : parts.map((p) => (
                          <section
                              key={p}
                              className='k-form-section'
                              aria-label={m.parts[p]}
                          >
                              <h3 className='k-form-section__title'>{m.parts[p]}</h3>
                              {part(p)}
                          </section>
                      ))}
                <FormError error={save.error} />
            </div>
        </DialogFrame>
    )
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
    const most = machine.kind === 'relay' ? 24 : 32
    if (name === machine.name) return {ok: false, hint: m.renaming.same}
    if (!NAME.test(name)) return {ok: false, hint: m.renaming.pattern}
    if (name.length > most) return {ok: false, hint: m.renaming.long(most)}
    if (names.includes(name)) return {ok: false, hint: m.renaming.taken(name)}
    return {ok: true, hint: m.renaming.free}
}

/**
 * Rename: in the manager at once, then to its new page; a relay's name on its devices too, if asked, for Publish.
 * Outside the draft, so its toast offers Undo, which renames it back as it was.
 */
export function RenameDialog({machine, onOpenChange}: {machine: Machine; onOpenChange: (open: boolean) => void}) {
    const id = useId()
    const [name, setName] = useState(machine.name)
    const [links, setLinks] = useState(false)
    const names = (useQuery(machinesQuery).data ?? []).map((x) => x.name)
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    const check = checkRename(name, machine, names)
    const to = async (from: string, body: Parameters<typeof renameMachine>[1]) => {
        const renamed = await renameMachine(from, body)
        await navigate({to: '/machines/$name', params: {name: body.name}})
        await machinesChanged(queryClient)
        return renamed
    }
    const rename = useMutation({
        mutationFn: () => to(machine.name, {name, links}),
        onSuccess: ({name: now, undo}) => {
            toast({
                title: m.renamed(now),
                icon: Pencil,
                action: (
                    <ToastUndo
                        onUndo={() =>
                            void to(now, undo).then(
                                () => toast({title: m.renamed(undo.name), icon: Pencil}),
                                notifyError,
                            )
                        }
                    />
                ),
            })
            onOpenChange(false)
        },
    })
    const typed = name !== machine.name
    return (
        <DialogFrame
            open
            onOpenChange={onOpenChange}
            size={machine.kind === 'relay' ? 'md' : 'sm'}
            title={m.renameTitle(machine.name)}
            description={m.renameDescription}
            onSubmit={(e) => {
                e.preventDefault()
                if (check.ok) rename.mutate()
            }}
            footer={
                <>
                    <KitButton
                        variant='ghost'
                        className='ml-auto'
                        onClick={() => onOpenChange(false)}
                    >
                        {en.common.cancel}
                    </KitButton>
                    <KitButton
                        type='submit'
                        variant='primary'
                        disabled={!check.ok}
                        loading={rename.isPending}
                    >
                        {m.rename}
                    </KitButton>
                </>
            }
        >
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
                        autoFocus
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
                {machine.kind === 'relay' && (
                    <CheckList label={m.renameLinks}>
                        <CheckChoice
                            checked={links}
                            onChange={setLinks}
                            label={m.renameLinks}
                            hint={m.renameLinksHint(machine.link_name ?? machine.name)}
                        />
                    </CheckList>
                )}
                <FormError error={rename.error} />
            </div>
        </DialogFrame>
    )
}
