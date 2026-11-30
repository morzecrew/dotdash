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
    Field,
    FieldHint,
    Input,
    Label,
    toast,
    type Tone,
} from '@morze/ui'
import {useMutation, useQueryClient} from '@tanstack/react-query'
import {Boxes, Plus} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {FormError} from '@/shared/ui/FormError'

import {addDevice, addGroup, editDevices, renewDevice, revokeDevices, type Device, type Group, type Pools} from './api'
import {CheckChoice, CheckList, RadioList} from './Choices'

const t = en.devices

/** What a row's menu or the selection's bar asks for: each its dialog, over the devices it names. */
export type Action =
    | {kind: 'edit'; device: Device}
    | {kind: 'move'; names: string[]; from: string}
    | {kind: 'pools'; device: Device}
    | {kind: 'join'; names: string[]}
    | {kind: 'leave'; names: string[]; pools: string[]}
    | {kind: 'renew'; device: Device}
    | {kind: 'revoke'; names: string[]}

/** A draft edit: refreshes every read the draft feeds, says so, and calls done. */
function useDraftEdit(run: () => Promise<unknown>, said: string, done: () => void) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: run,
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: said, tone: 'success'})
            done()
        },
    })
}

type FormProps = {
    title: string
    description: ReactNode
    submit: string
    onSubmit: () => void
    onClose: () => void
    pending: boolean
    error: unknown
    disabled?: boolean
    children: ReactNode
}

/** A dialog that is a form: its fields, why it failed, Cancel and its own button. */
function FormDialog({title, description, submit, onSubmit, onClose, pending, error, disabled, children}: FormProps) {
    return (
        <Dialog
            open
            onOpenChange={(open) => !open && onClose()}
        >
            <DialogContent size='md'>
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </DialogHeader>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        onSubmit()
                    }}
                >
                    {children}
                    <FormError error={error} />
                    <DialogFooter>
                        <Button
                            type='button'
                            variant='secondary'
                            onClick={onClose}
                        >
                            {en.common.cancel}
                        </Button>
                        <Button
                            type='submit'
                            loading={pending}
                            disabled={disabled}
                        >
                            {submit}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

type ConfirmProps = {
    title: string
    description: ReactNode
    action: string
    tone: Tone
    onConfirm: () => void
    onClose: () => void
}

/** An action asked once more, open while it is asked: a menu item can't be its trigger. */
function ConfirmDialog({title, description, action, tone, onConfirm, onClose}: ConfirmProps) {
    return (
        <AlertDialog
            open
            onOpenChange={(open) => !open && onClose()}
        >
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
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

type Context = {groups: Group[]; pools: Pools; devices: Device[]}

/** Each pool by name, with a line of what it holds: so many devices, so many hosts. */
function poolOptions(names: string[], {pools, devices}: Context) {
    const known = new Set(devices.map((d) => d.name))
    return names.map((p) => {
        const members = pools[p] ?? []
        const n = members.filter((m) => known.has(m)).length
        return {name: p, hint: t.poolSummary(n, members.length - n)}
    })
}

/** The dialog an action opens, and nothing while none is asked; done once the draft took it. */
export function DeviceAction({
    action,
    onClose,
    onDone,
    ...context
}: Context & {action: Action | null; onClose: () => void; onDone: (names: string[]) => void}) {
    const queryClient = useQueryClient()
    const confirmed = useMutation({
        mutationFn: (a: Action) => (a.kind === 'renew' ? renewDevice(a.device.name) : revokeDevices(names(a))),
        onSuccess: async (_, a) => {
            await draftChanged(queryClient)
            toast({title: a.kind === 'renew' ? t.renewed(a.device.name) : t.revoked(names(a).length), tone: 'success'})
            onDone(names(a))
        },
        onError: notifyError,
    })
    if (!action) return null
    const done = () => {
        onDone(names(action))
        onClose()
    }
    switch (action.kind) {
        case 'edit':
            return (
                <EditDialog
                    device={action.device}
                    onClose={onClose}
                    onDone={done}
                />
            )
        case 'move':
            return (
                <MoveDialog
                    names={action.names}
                    from={action.from}
                    groups={context.groups}
                    onClose={onClose}
                    onDone={done}
                />
            )
        case 'pools':
            return (
                <PoolsDialog
                    title={t.poolsTitle(action.device.name)}
                    submit={t.save}
                    names={[action.device.name]}
                    offered={Object.keys(context.pools)}
                    initial={action.device.pools}
                    context={context}
                    onClose={onClose}
                    onDone={done}
                />
            )
        case 'join':
            return (
                <PoolsDialog
                    title={t.joinTitle(action.names.length)}
                    submit={t.joinAction}
                    names={action.names}
                    offered={Object.keys(context.pools)}
                    initial={[]}
                    context={context}
                    onClose={onClose}
                    onDone={done}
                />
            )
        case 'leave':
            return (
                <PoolsDialog
                    title={t.leaveTitle(action.names.length)}
                    submit={t.leaveAction}
                    leave
                    names={action.names}
                    offered={action.pools}
                    initial={[]}
                    context={context}
                    onClose={onClose}
                    onDone={done}
                />
            )
        case 'renew':
            return (
                <ConfirmDialog
                    title={t.renewTitle(action.device.name)}
                    description={t.renewDescription}
                    action={t.renewAction}
                    tone='warning'
                    onConfirm={() => confirmed.mutate(action)}
                    onClose={onClose}
                />
            )
        case 'revoke':
            return (
                <ConfirmDialog
                    title={t.revokeTitle(action.names)}
                    description={t.revokeDescription(action.names)}
                    action={t.revokeAction}
                    tone='danger'
                    onConfirm={() => confirmed.mutate(action)}
                    onClose={onClose}
                />
            )
    }
}

const names = (a: Action) => ('device' in a ? [a.device.name] : a.names)

type DialogProps = {onClose: () => void; onDone: () => void}

function EditDialog({device, onClose, onDone}: DialogProps & {device: Device}) {
    const [desktop, setDesktop] = useState(device.desktop)
    const save = useDraftEdit(() => editDevices({names: [device.name], desktop}), t.saved, onDone)
    return (
        <FormDialog
            title={t.editTitle(device.name)}
            description={t.editDescription}
            submit={t.save}
            onSubmit={() => save.mutate()}
            onClose={onClose}
            pending={save.isPending}
            error={save.error}
            disabled={desktop === device.desktop}
        >
            <CheckList label={t.editTitle(device.name)}>
                <CheckChoice
                    checked={desktop}
                    onChange={setDesktop}
                    label={t.desktop}
                    hint={t.desktopHint}
                />
            </CheckList>
        </FormDialog>
    )
}

/** A server group per row, with its servers and devices: what a picker of groups offers. */
const groupOptions = (groups: Group[]) =>
    groups.map((g) => ({value: g.name, label: g.name, hint: t.groupSummary(g.servers, g.devices.length)}))

function MoveDialog({
    names,
    from,
    groups,
    onClose,
    onDone,
}: DialogProps & {names: string[]; from: string; groups: Group[]}) {
    const others = groups.filter((g) => g.name !== from)
    const [to, setTo] = useState(others[0]?.name ?? '')
    const move = useDraftEdit(() => editDevices({names, group: to}), t.moved(names.length, to), onDone)
    return (
        <FormDialog
            title={t.moveTitle(names)}
            description={t.moveDescription}
            submit={t.moveAction}
            onSubmit={() => move.mutate()}
            onClose={onClose}
            pending={move.isPending}
            error={move.error}
            disabled={!to}
        >
            <RadioList
                label={t.group}
                value={to}
                onChange={setTo}
                options={groupOptions(others)}
            />
            <Alert tone='warning'>
                <AlertDescription>{t.moveWarning}</AlertDescription>
            </Alert>
        </FormDialog>
    )
}

type PoolsProps = DialogProps & {
    title: string
    submit: string
    names: string[]
    /** The pools to tick, and those ticked at first: a device's own, edited whole. */
    offered: string[]
    initial: string[]
    /** Ticked pools are left, not joined. */
    leave?: boolean
    context: Context
}

function PoolsDialog({title, submit, names, offered, initial, leave, context, onClose, onDone}: PoolsProps) {
    const [picked, setPicked] = useState(initial)
    const join = leave ? [] : picked.filter((p) => !initial.includes(p))
    const left = leave ? picked : initial.filter((p) => !picked.includes(p))
    const save = useDraftEdit(() => editDevices({names, join, leave: left}), en.pools.saved, onDone)
    return (
        <FormDialog
            title={title}
            description={t.poolsDescription}
            submit={submit}
            onSubmit={() => save.mutate()}
            onClose={onClose}
            pending={save.isPending}
            error={save.error}
            disabled={!join.length && !left.length}
        >
            {offered.length ? (
                <CheckList label={en.pools.title}>
                    {poolOptions(offered, context).map((p) => (
                        <CheckChoice
                            key={p.name}
                            checked={picked.includes(p.name)}
                            onChange={(on) => setPicked(on ? [...picked, p.name] : picked.filter((x) => x !== p.name))}
                            label={p.name}
                            hint={p.hint}
                        />
                    ))}
                </CheckList>
            ) : (
                <p className='text-sm text-(--mz-text-dim)'>{t.noPoolsYet}</p>
            )}
        </FormDialog>
    )
}

export function AddGroup() {
    const id = useId()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const queryClient = useQueryClient()
    const add = useMutation({
        mutationFn: () => addGroup(name.trim()),
        onSuccess: async () => {
            await draftChanged(queryClient)
            setOpen(false)
            setName('')
        },
    })
    return (
        <Dialog
            open={open}
            onOpenChange={setOpen}
        >
            <DialogTrigger asChild>
                <Button variant='secondary'>
                    <Boxes />
                    {t.addGroup}
                </Button>
            </DialogTrigger>
            <DialogContent size='sm'>
                <DialogHeader>
                    <DialogTitle>{t.addGroup}</DialogTitle>
                    <DialogDescription>{t.groupNameHint}</DialogDescription>
                </DialogHeader>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        add.mutate()
                    }}
                >
                    <Field>
                        <Label htmlFor={id}>{t.groupName}</Label>
                        <Input
                            id={id}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            maxLength={16}
                            required
                            autoFocus
                        />
                    </Field>
                    <FormError error={add.error} />
                    <DialogFooter>
                        <Button
                            type='submit'
                            loading={add.isPending}
                        >
                            {t.add}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

/** A new device: its name, typed; its group, desktop and pools, picked. */
export function AddDevice(context: Context) {
    const {groups, pools} = context
    const id = useId()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [group, setGroup] = useState(groups[0]?.name ?? '')
    const [desktop, setDesktop] = useState(false)
    const [picked, setPicked] = useState<string[]>([])
    const queryClient = useQueryClient()
    const add = useMutation({
        mutationFn: () => addDevice({name: name.trim(), group: group || null, desktop, pools: picked}),
        onSuccess: async (device) => {
            await draftChanged(queryClient)
            toast({title: t.added(device.name), tone: 'success'})
            setOpen(false)
            setName('')
            setDesktop(false)
            setPicked([])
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
                    {t.addDevice}
                </Button>
            </DialogTrigger>
            <DialogContent size='md'>
                <DialogHeader>
                    <DialogTitle>{t.addDevice}</DialogTitle>
                    <DialogDescription>{t.addDeviceDescription}</DialogDescription>
                </DialogHeader>
                <form
                    className='flex flex-col gap-5'
                    onSubmit={(e) => {
                        e.preventDefault()
                        add.mutate()
                    }}
                >
                    <Field>
                        <Label htmlFor={`${id}-name`}>{t.name}</Label>
                        <Input
                            id={`${id}-name`}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            maxLength={32}
                            required
                            autoFocus
                        />
                        <FieldHint>{t.nameHint}</FieldHint>
                    </Field>
                    {groups.length > 1 && (
                        <Field>
                            <Label>{t.group}</Label>
                            <RadioList
                                label={t.group}
                                value={group}
                                onChange={setGroup}
                                options={groupOptions(groups)}
                            />
                        </Field>
                    )}
                    <CheckList label={t.desktop}>
                        <CheckChoice
                            checked={desktop}
                            onChange={setDesktop}
                            label={t.desktop}
                            hint={t.desktopHint}
                        />
                    </CheckList>
                    {Object.keys(pools).length > 0 && (
                        <Field>
                            <Label>{en.pools.title}</Label>
                            <CheckList label={en.pools.title}>
                                {poolOptions(Object.keys(pools), context).map((p) => (
                                    <CheckChoice
                                        key={p.name}
                                        checked={picked.includes(p.name)}
                                        onChange={(on) =>
                                            setPicked(on ? [...picked, p.name] : picked.filter((x) => x !== p.name))
                                        }
                                        label={p.name}
                                        hint={p.hint}
                                    />
                                ))}
                            </CheckList>
                            <FieldHint>{t.poolsDescription}</FieldHint>
                        </Field>
                    )}
                    <FormError error={add.error} />
                    <DialogFooter>
                        <Button
                            type='submit'
                            loading={add.isPending}
                        >
                            {t.add}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
