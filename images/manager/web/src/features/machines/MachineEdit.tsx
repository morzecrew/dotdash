import {
    Button,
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
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
    toast,
    ToastAction,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {Plus} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {groupsQuery, poolsQuery} from '@/features/devices/api'
import {CheckChoice, CheckList} from '@/features/devices/Choices'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {CredentialField} from '@/shared/ui/CredentialField'
import {FormError} from '@/shared/ui/FormError'

import {addMachine, editMachine, machinesQuery, removeMachine, renameMachine, type Machine, type Settings} from './api'
import {blank, changedParts, MachineForm, type Choices, type Kind, type Part} from './MachineForm'

const m = en.machine
const f = en.forms

/** What a machine's settings can name: the draft's groups, its relays, what a canary may watch, and its pools. */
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
                <Button>
                    <Plus />
                    {m.add}
                </Button>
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
 * A machine's settings and own credential, edited into the draft, a tab per part. Mounted while open, so each edit
 * starts afresh; a tab with something changed carries a dot.
 */
export function SettingsDialog({machine, onOpenChange}: {machine: Machine; onOpenChange: (open: boolean) => void}) {
    const [edited, setEdited] = useState<Settings | null>(null)
    const [credentials, setCredentials] = useState('')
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
    const parts: Part[] = [
        'general',
        ...(machine.kind === 'relay' ? (['links'] as const) : []),
        'release',
        'credential',
    ]
    const changed = changedParts(machine.settings, edited, credentials)
    return (
        <Dialog
            open
            onOpenChange={onOpenChange}
        >
            <DialogContent size='lg'>
                <DialogHeader>
                    <DialogTitle>{m.editTitle(machine.name)}</DialogTitle>
                </DialogHeader>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        save.mutate({settings: edited ?? undefined, credentials: credentials || undefined})
                    }}
                >
                    <Tabs
                        orientation='vertical'
                        defaultValue='general'
                        className='items-start gap-6'
                    >
                        <TabsList
                            aria-label={m.parts.label}
                            className='w-36 shrink-0'
                        >
                            {parts.map((p) => (
                                <TabsTrigger
                                    key={p}
                                    value={p}
                                    className='justify-between'
                                    count={changed.has(p) ? <span aria-label={m.changed}>•</span> : undefined}
                                >
                                    {m.parts[p]}
                                </TabsTrigger>
                            ))}
                        </TabsList>
                        {parts.map((p) => (
                            <TabsContent
                                key={p}
                                value={p}
                                className='flex min-h-72 min-w-0 flex-col gap-4'
                            >
                                {p === 'credential' ? (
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
                                )}
                            </TabsContent>
                        ))}
                    </Tabs>
                    <FormError error={save.error} />
                    <DialogFooter className='items-center'>
                        <DialogDescription className='mr-auto text-xs'>{m.toDraft}</DialogDescription>
                        <Button
                            type='button'
                            variant='ghost'
                            onClick={() => onOpenChange(false)}
                        >
                            {en.common.cancel}
                        </Button>
                        <Button
                            type='submit'
                            disabled={!changed.size}
                            loading={save.isPending}
                        >
                            {en.common.save}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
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

/**
 * Rename: in the manager at once, then to its new page; a relay's name on its devices too, if asked, for Publish.
 * Outside the draft, so its toast offers Undo, which renames it back as it was.
 */
export function RenameDialog({machine, onOpenChange}: {machine: Machine; onOpenChange: (open: boolean) => void}) {
    const id = useId()
    const [name, setName] = useState(machine.name)
    const [links, setLinks] = useState(false)
    const queryClient = useQueryClient()
    const navigate = useNavigate()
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
                tone: 'success',
                action: (
                    <ToastAction
                        altText={m.undo}
                        onClick={() =>
                            to(now, undo).then(() => toast({title: m.renamed(undo.name), tone: 'success'}), notifyError)
                        }
                    >
                        {m.undo}
                    </ToastAction>
                ),
            })
            onOpenChange(false)
        },
    })
    return (
        <Dialog
            open
            onOpenChange={onOpenChange}
        >
            <DialogContent size='md'>
                <DialogHeader>
                    <DialogTitle>{m.renameTitle(machine.name)}</DialogTitle>
                    <DialogDescription>{m.renameDescription}</DialogDescription>
                </DialogHeader>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        rename.mutate()
                    }}
                >
                    <Field>
                        <Label htmlFor={`${id}-name`}>{f.name}</Label>
                        <Input
                            id={`${id}-name`}
                            value={name}
                            pattern={
                                machine.kind === 'relay' ? '[a-z0-9][a-z0-9\\-]{0,23}' : '[a-z0-9][a-z0-9\\-]{0,31}'
                            }
                            required
                            autoFocus
                            onChange={(e) => setName(e.target.value)}
                        />
                    </Field>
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
                    <DialogFooter>
                        <Button
                            type='button'
                            variant='ghost'
                            onClick={() => onOpenChange(false)}
                        >
                            {en.common.cancel}
                        </Button>
                        <Button
                            type='submit'
                            disabled={!name || name === machine.name}
                            loading={rename.isPending}
                        >
                            {m.rename}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
