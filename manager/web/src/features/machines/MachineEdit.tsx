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
    toast,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {Plus} from 'lucide-react'
import {useId, useState} from 'react'

import {groupsQuery} from '@/features/devices/api'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {Confirm} from '@/shared/ui/Confirm'
import {CredentialField} from '@/shared/ui/CredentialField'
import {FormError} from '@/shared/ui/FormError'

import {addMachine, editMachine, machinesQuery, removeMachine, type Machine, type Settings} from './api'
import {blank, MachineForm, type Choices, type Kind} from './MachineForm'

const m = en.machine
const f = en.forms

/** What a machine's settings can name: the draft's groups, its relays, and what a canary may watch. */
export function useChoices(except?: string): Choices {
    const groups = useQuery(groupsQuery).data ?? []
    const machines = useQuery(machinesQuery).data ?? []
    return {
        groups: groups.map((g) => g.name),
        relays: machines.filter((x) => x.kind === 'relay' && x.name !== except).map((x) => x.name),
        watchable: machines.filter((x) => x.kind === 'server' || x.kind === 'relay').map((x) => x.name),
    }
}

/** Refreshes what a machine edit changes: the draft's reads and the machines. */
async function machinesChanged(queryClient: ReturnType<typeof useQueryClient>) {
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

/** A machine's settings and own credential, edited in the draft; and Remove. */
export function MachineSettingsCard({machine}: {machine: Machine}) {
    const [edited, setEdited] = useState<Settings | null>(null)
    const [credentials, setCredentials] = useState('')
    const choices = useChoices(machine.name)
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    const save = useMutation({
        mutationFn: (body: {settings?: Settings; credentials?: string}) => editMachine(machine.name, body),
        onSuccess: async () => {
            await machinesChanged(queryClient)
            setEdited(null)
            setCredentials('')
            toast({title: m.saved, tone: 'success'})
        },
    })
    const remove = useMutation({
        mutationFn: () => removeMachine(machine.name),
        onSuccess: async () => {
            await machinesChanged(queryClient)
            toast({title: m.removed(machine.name)})
            await navigate({to: '/machines'})
        },
    })
    return (
        <Card>
            <CardHeader>
                <CardTitle>{m.settings}</CardTitle>
                <CardDescription>{m.settingsDescription}</CardDescription>
                <CardAction>
                    <Confirm
                        title={m.removeTitle(machine.name)}
                        description={m.removeDescription}
                        action={m.remove}
                        onConfirm={() => remove.mutate()}
                    />
                </CardAction>
            </CardHeader>
            <CardContent>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        save.mutate({settings: edited ?? undefined, credentials: credentials || undefined})
                    }}
                >
                    <MachineForm
                        value={edited ?? machine.settings}
                        onChange={setEdited}
                        choices={choices}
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
                    <FormError error={save.error ?? remove.error} />
                    <div>
                        <Button
                            type='submit'
                            disabled={!edited && !credentials}
                            loading={save.isPending}
                        >
                            {en.common.save}
                        </Button>
                    </div>
                </form>
            </CardContent>
        </Card>
    )
}
