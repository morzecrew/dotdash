import {
    Button,
    Card,
    CardAction,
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
    Sheet,
    SheetBody,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    toast,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {Pencil, Plus} from 'lucide-react'
import {useId, useState} from 'react'

import {groupsQuery, poolsQuery} from '@/features/devices/api'
import {CheckChoice, CheckList} from '@/features/devices/Choices'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {CredentialField} from '@/shared/ui/CredentialField'
import {FormError} from '@/shared/ui/FormError'

import {addMachine, editMachine, machinesQuery, removeMachine, renameMachine, type Machine, type Settings} from './api'
import {Fields, Row} from './badges'
import {blank, MachineForm, type Choices, type Kind} from './MachineForm'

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

const s = en.machines.settingNames
/** A setting left unset, by what the service makes of it. */
const UNSET: Record<string, string> = {
    group: f.groupAuto,
    groups: en.machines.every,
    tunnel_group: f.tunnelGroupAuto,
    ipv6: f.ipv6Network,
    pools: en.machines.everyDevice,
}

function shown(key: string, value: unknown): string {
    if (typeof value === 'boolean') return value ? en.machines.yes : en.machines.no
    if (Array.isArray(value)) return value.length ? value.join(', ') : (UNSET[key] ?? en.machines.none)
    return value == null || value === '' ? (UNSET[key] ?? en.machines.none) : String(value)
}

/** A machine's settings as the draft has them, read; Edit settings opens them in a sheet. */
export function SettingsCard({machine}: {machine: Machine}) {
    const [open, setOpen] = useState(false)
    const {kind, ...values} = machine.settings
    const vias = 'via' in values && values.via?.length
    const rows = Object.entries(values).filter(([k]) => vias || !k.startsWith('via_'))
    return (
        <Card className='lg:col-span-2'>
            <CardHeader>
                <CardTitle
                    role='heading'
                    aria-level={2}
                >
                    {m.settings}
                </CardTitle>
                <CardDescription>{m.settingsDescription}</CardDescription>
                {kind !== 'client' && (
                    <CardAction>
                        <Button
                            variant='secondary'
                            size='sm'
                            onClick={() => setOpen(true)}
                        >
                            <Pencil />
                            {m.editSettings}
                        </Button>
                    </CardAction>
                )}
            </CardHeader>
            <CardContent>
                <Fields wide>
                    {rows.map(([k, v]) => (
                        <Row
                            key={k}
                            label={s[k] ?? k}
                        >
                            {shown(k, v)}
                        </Row>
                    ))}
                    <Row label={s.credentials ?? f.credentials}>
                        {machine.own_credentials ? en.machines.yes : en.machines.no}
                    </Row>
                    {machine.link_name && <Row label={m.linkName}>{machine.link_name}</Row>}
                    {machine.folder && <Row label={m.folder}>{`backups/${machine.folder}/`}</Row>}
                </Fields>
            </CardContent>
            <EditSettings
                machine={machine}
                open={open}
                onOpenChange={setOpen}
            />
        </Card>
    )
}

/** A machine's settings and own credential, edited into the draft. Mounted while open, so each edit starts afresh. */
function EditSettings({
    machine,
    open,
    onOpenChange,
}: {
    machine: Machine
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
        >
            <SheetContent size='lg'>
                <SheetHeader>
                    <SheetTitle>{m.editTitle(machine.name)}</SheetTitle>
                    <SheetDescription>{m.settingsDescription}</SheetDescription>
                </SheetHeader>
                {open && (
                    <EditForm
                        machine={machine}
                        onDone={() => onOpenChange(false)}
                    />
                )}
            </SheetContent>
        </Sheet>
    )
}

function EditForm({machine, onDone}: {machine: Machine; onDone: () => void}) {
    const [edited, setEdited] = useState<Settings | null>(null)
    const [credentials, setCredentials] = useState('')
    const choices = useChoices(machine.name)
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: (body: {settings?: Settings; credentials?: string}) => editMachine(machine.name, body),
        onSuccess: async () => {
            await machinesChanged(queryClient)
            toast({title: m.saved, tone: 'success'})
            onDone()
        },
    })
    return (
        <form
            className='contents'
            onSubmit={(e) => {
                e.preventDefault()
                save.mutate({settings: edited ?? undefined, credentials: credentials || undefined})
            }}
        >
            <SheetBody className='flex flex-col gap-5'>
                <MachineForm
                    value={edited ?? machine.settings}
                    onChange={setEdited}
                    choices={choices}
                    staged={machine.staged}
                />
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
                <FormError error={save.error} />
            </SheetBody>
            <SheetFooter>
                <Button
                    type='button'
                    variant='ghost'
                    onClick={onDone}
                >
                    {en.common.cancel}
                </Button>
                <Button
                    type='submit'
                    disabled={!edited && !credentials}
                    loading={save.isPending}
                >
                    {en.common.save}
                </Button>
            </SheetFooter>
        </form>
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

/** Rename: in the manager at once, then to its new page; a relay's name on its devices too, if asked, for Publish. */
export function RenameDialog({machine, onOpenChange}: {machine: Machine; onOpenChange: (open: boolean) => void}) {
    const id = useId()
    const [name, setName] = useState(machine.name)
    const [links, setLinks] = useState(false)
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    const rename = useMutation({
        mutationFn: () => renameMachine(machine.name, {name, links}),
        onSuccess: async () => {
            await navigate({to: '/machines/$name', params: {name}})
            await machinesChanged(queryClient)
            toast({title: m.renamed(name), tone: 'success'})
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
