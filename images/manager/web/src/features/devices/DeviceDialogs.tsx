import {cn} from '@morze/ui'
import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {ArrowRightLeft, CircleX, Layers, Monitor, Pencil, Plus, Smartphone, TriangleAlert} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {machinesQuery} from '@/features/machines/api'
import {draftChanged} from '@/features/network/api'
import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {ConfirmDialog, DialogFrame} from '@/shared/ui/Dialog'
import {toast, ToastUndo} from '@/shared/ui/Toast'
import {Switch} from '@/shared/ui/Switch'

import {
    addDevice,
    addGroup,
    editDevices,
    poolHostsQuery,
    renameDevice,
    renewDevice,
    revokeDevices,
    type Device,
    type Group,
    type Pools,
} from './api'
import {CheckChoice, CheckList, RadioList} from './Choices'
import {LinksDialog} from './LinksDialog'
import {checkName, takenIn} from './rename'

const t = en.devices

/**
 * What a row's menu or the selection's bar asks for: each its dialog, over the devices it names by id (<name>@<group>).
 * A rename, move or pools edit opened from a device's Edit goes back to it (`back`) once done, under its id then.
 */
export type Action =
    | {kind: 'links'; device: Device}
    | {kind: 'edit'; id: string}
    | {kind: 'rename'; device: Device; back?: boolean}
    | {kind: 'move'; ids: string[]; from: string; back?: boolean}
    | {kind: 'pools'; device: Device; back?: boolean}
    | {kind: 'join'; ids: string[]}
    | {kind: 'leave'; ids: string[]; pools: string[]}
    | {kind: 'renew'; device: Device}
    | {kind: 'revoke'; ids: string[]}

/** A device's name, from its id: one group's selection names its devices so. */
const nameOf = (id: string) => id.slice(0, id.lastIndexOf('@'))
const groupOf = (id: string) => id.slice(id.lastIndexOf('@') + 1)

/** Why the last submit failed, under the form, in the kit's danger wash. */
export function Refused({error}: {error: unknown}) {
    if (!error || (error instanceof Error && error.name === 'StepUpCancelled')) return null
    return (
        <div
            className='k-alert'
            role='alert'
        >
            <CircleX className='k-icon' />
            <span>{errorText(error)}</span>
        </div>
    )
}

/** A draft edit: refreshes every read the draft feeds, says so, and calls done. */
function useDraftEdit<T>(run: () => Promise<T>, said: string, done: (result: T) => void) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: run,
        onSuccess: async (result) => {
            await draftChanged(queryClient)
            toast({title: said, tone: 'success'})
            done(result)
        },
    })
}

type FormProps = {
    size?: 'sm' | 'md' | 'lg'
    title: ReactNode
    description?: ReactNode
    /** The primary: what happens ("Move to b", "Save to draft"), off until there is something to send. */
    submit: ReactNode
    disabled?: boolean
    pending: boolean
    error: unknown
    /** The foot's muted line: "To the draft until Publish". */
    note?: ReactNode
    onSubmit: () => void
    onClose: () => void
    children: ReactNode
}

/** A dialog that is a form, open while it is asked: its fields, why it failed, Cancel and its own button. */
export function FormDialog({
    size = 'md',
    title,
    description,
    submit,
    disabled,
    pending,
    error,
    note,
    onSubmit,
    onClose,
    children,
}: FormProps) {
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && onClose()}
            size={size}
            title={title}
            description={description}
            note={note}
            onSubmit={(e) => {
                e.preventDefault()
                if (!disabled) onSubmit()
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        className={note ? undefined : 'ml-auto'}
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        loading={pending}
                        disabled={disabled}
                    >
                        {submit}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                {children}
                <Refused error={error} />
            </div>
        </DialogFrame>
    )
}

type Context = {groups: Group[]; pools: Pools; devices: Device[]}

/** Each pool by name, with a line of what it holds: its devices, its relay hosts and its CDN hosts. */
function usePoolOptions(names: string[], {pools, devices}: Context) {
    const hosts = useSuspenseQuery(poolHostsQuery).data
    const known = new Set(devices.map((d) => d.id))
    return names.map((p) => {
        const members = pools[p] ?? []
        const kind = (k: 'relay' | 'cdn') => members.filter((m) => hosts.some((h) => h.host === m && h.kind === k))
        return {
            name: p,
            hint: [
                t.deviceCount(members.filter((m) => known.has(m)).length),
                kind('relay').length > 0 && t.relayHosts(kind('relay').length),
                kind('cdn').length > 0 && t.cdnHosts(kind('cdn').length),
            ]
                .filter(Boolean)
                .join(' · '),
        }
    })
}

/** A server group per row, with its servers and devices: what a picker of groups offers. */
const groupOption = (g: Group) => ({value: g.name, label: g.name, hint: t.groupHint(g.servers, g.devices.length)})

/** The dialog an action opens, and nothing while none is asked; done once the draft took it. */
export function DeviceAction({
    action,
    onAction,
    onDone,
    ...context
}: Context & {action: Action | null; onAction: (action: Action | null) => void; onDone: (ids: string[]) => void}) {
    const queryClient = useQueryClient()
    const confirmed = useMutation({
        mutationFn: (a: Extract<Action, {kind: 'renew' | 'revoke'}>) =>
            a.kind === 'renew' ? renewDevice(a.device.id) : revokeDevices(a.ids),
        onSuccess: async (_, a) => {
            await draftChanged(queryClient)
            toast({title: a.kind === 'renew' ? t.renewed(a.device.name) : t.revoked(a.ids.length), tone: 'success'})
            onDone(a.kind === 'renew' ? [a.device.id] : a.ids)
        },
        onError: notifyError,
    })
    if (!action) return null
    const close = () => onAction(null)
    // Back to the device's Edit when it opened this, under its id after the edit: a rename or move changes it.
    const back = (id?: string) => ('back' in action && action.back && id ? onAction({kind: 'edit', id}) : close())
    const done = (ids: string[], id = ids[0]) => {
        onDone(ids)
        back(id)
    }
    const cancel = () =>
        back(action.kind === 'move' ? action.ids[0] : 'device' in action ? action.device.id : undefined)
    switch (action.kind) {
        case 'links':
            return (
                <LinksDialog
                    device={action.device}
                    onClose={close}
                />
            )
        case 'edit':
            return (
                <EditDialog
                    id={action.id}
                    {...context}
                    onAction={onAction}
                />
            )
        case 'rename':
            return (
                <RenameDialog
                    device={action.device}
                    devices={context.devices}
                    onClose={cancel}
                    onDone={(renamed) => done([action.device.id], renamed.id)}
                />
            )
        case 'move':
            return (
                <MoveDialog
                    ids={action.ids}
                    from={action.from}
                    groups={context.groups}
                    devices={context.devices}
                    onClose={cancel}
                    onDone={(to) => done(action.ids, action.ids[0] && `${nameOf(action.ids[0])}@${to}`)}
                />
            )
        case 'pools':
            return (
                <PoolsDialog
                    title={t.poolsTitle(action.device.name)}
                    submit={t.saveToDraft}
                    ids={[action.device.id]}
                    offered={Object.keys(context.pools)}
                    initial={action.device.pools}
                    context={context}
                    onClose={cancel}
                    onDone={() => done([action.device.id])}
                />
            )
        case 'join':
            return (
                <PoolsDialog
                    title={t.joinTitle(action.ids.length)}
                    submit={t.joinAction}
                    ids={action.ids}
                    offered={Object.keys(context.pools)}
                    initial={[]}
                    context={context}
                    onClose={close}
                    onDone={() => done(action.ids)}
                />
            )
        case 'leave':
            return (
                <PoolsDialog
                    title={t.leaveTitle(action.ids.length)}
                    submit={t.leaveAction}
                    leave
                    ids={action.ids}
                    offered={action.pools}
                    initial={[]}
                    context={context}
                    onClose={close}
                    onDone={() => done(action.ids)}
                />
            )
        case 'renew':
            return (
                <ConfirmDialog
                    open
                    onOpenChange={(open) => !open && close()}
                    title={t.renewTitle(action.device.name)}
                    description={t.renewDescription}
                    confirm={t.renewAction}
                    onConfirm={() => confirmed.mutate(action)}
                />
            )
        case 'revoke':
            return (
                <ConfirmDialog
                    open
                    onOpenChange={(open) => !open && close()}
                    title={t.revokeTitle(action.ids.map(nameOf))}
                    description={t.revokeDescription(action.ids.length)}
                    confirm={t.revokeAction(action.ids.length)}
                    danger
                    onConfirm={() => confirmed.mutate(action)}
                >
                    <div className='k-names'>
                        {action.ids.map((id) => {
                            const Icon = context.devices.find((d) => d.id === id)?.desktop ? Monitor : Smartphone
                            return (
                                <span key={id}>
                                    <Icon className='k-icon k-icon--sm' />
                                    {nameOf(id)} <span className='k-muted'>{groupOf(id)}</span>
                                </span>
                            )
                        })}
                    </div>
                </ConfirmDialog>
            )
    }
}

/** A device's name, group, pools and desktop: Rename…, Move… and Pools… open their dialogs, Desktop saves at once. */
function EditDialog({
    id,
    groups,
    pools,
    devices,
    onAction,
}: Context & {id: string; onAction: (action: Action | null) => void}) {
    const queryClient = useQueryClient()
    const desktop = useMutation({
        mutationFn: (on: boolean) => editDevices({devices: [id], desktop: on}),
        onSuccess: async (_, on) => {
            await draftChanged(queryClient)
            toast({title: on ? t.desktopOn(nameOf(id)) : t.desktopOff(nameOf(id)), tone: 'success'})
        },
        onError: notifyError,
    })
    const device = devices.find((d) => d.id === id)
    if (!device) return null
    const close = () => onAction(null)
    const servers = groups.find((g) => g.name === device.group)?.servers ?? []
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && close()}
            size='md'
            title={t.editTitle(device.name)}
            note={t.toDraft}
            footer={
                <Button
                    variant='ghost'
                    onClick={close}
                >
                    {t.close}
                </Button>
            }
        >
            <div className='k-field-row k-field-row--end'>
                <div className='k-field-row__text'>
                    <span className='k-field-row__label'>{t.name}</span>
                    <span className='k-hint'>{t.edit.name}</span>
                </div>
                <Button
                    size='sm'
                    onClick={() => onAction({kind: 'rename', device, back: true})}
                >
                    <Pencil className='k-icon k-icon--sm' />
                    {t.edit.rename}
                </Button>
            </div>
            <div className='k-field-row k-field-row--end'>
                <div className='k-field-row__text'>
                    <span className='k-field-row__label'>{device.group}</span>
                    <span className='k-hint'>{t.edit.group(servers)}</span>
                </div>
                <Button
                    size='sm'
                    disabled={groups.length < 2}
                    onClick={() => onAction({kind: 'move', ids: [id], from: device.group, back: true})}
                >
                    <ArrowRightLeft className='k-icon k-icon--sm' />
                    {t.edit.move}
                </Button>
            </div>
            <div className='k-field-row k-field-row--end'>
                <div className='k-field-row__text'>
                    <span className='k-field-row__label'>
                        {device.pools.length ? device.pools.join(', ') : t.noPools}
                    </span>
                    <span className='k-hint'>{t.edit.pools(device.pools)}</span>
                </div>
                <Button
                    size='sm'
                    disabled={!Object.keys(pools).length}
                    onClick={() => onAction({kind: 'pools', device, back: true})}
                >
                    <Layers className='k-icon k-icon--sm' />
                    {t.edit.poolsAction}
                </Button>
            </div>
            <div className='k-field-row k-field-row--end'>
                <div className='k-field-row__text'>
                    <span className='k-field-row__label'>{t.desktop}</span>
                    <span className='k-hint'>{t.desktopHint}</span>
                </div>
                <Switch
                    aria-label={t.desktop}
                    checked={desktop.isPending ? !!desktop.variables : device.desktop}
                    disabled={desktop.isPending}
                    onCheckedChange={(on) => desktop.mutate(on)}
                />
            </div>
        </DialogFrame>
    )
}

/** A device's name, checked as it is typed; it keeps its id and links, and the servers learn it at Publish. */
function RenameDialog({
    device,
    devices,
    onClose,
    onDone,
}: {
    device: Device
    devices: Device[]
    onClose: () => void
    onDone: (renamed: Device) => void
}) {
    const id = useId()
    // Machines' names are the roster's too; the server checks again either way.
    const machines = (useQuery(machinesQuery).data ?? []).map((m) => m.name)
    const [name, setName] = useState(device.name)
    const queryClient = useQueryClient()
    const undo = (renamed: Device) =>
        renameDevice(renamed.id, device.name)
            .then(() => draftChanged(queryClient))
            .catch(notifyError)
    const save = useMutation({
        mutationFn: () => renameDevice(device.id, name.trim()),
        onSuccess: async (renamed) => {
            await draftChanged(queryClient)
            onDone(renamed)
            toast({
                title: t.renamed(device.name, renamed.name),
                description: t.renamedLine,
                icon: Pencil,
                action: <ToastUndo onUndo={() => void undo(renamed)} />,
            })
        },
    })
    const check = checkName(name.trim(), device, devices, machines)
    const bad = !check.ok && name.trim() !== device.name
    return (
        <FormDialog
            size='sm'
            title={t.renameTitle(device.name)}
            description={t.renameDescription}
            submit={t.renameAction}
            disabled={!check.ok}
            pending={save.isPending}
            error={save.error}
            onSubmit={() => save.mutate()}
            onClose={onClose}
        >
            <div className={cn('k-field', bad && 'is-invalid')}>
                <label
                    className='k-label'
                    htmlFor={id}
                >
                    {t.newName}
                </label>
                <input
                    id={id}
                    className='k-input'
                    value={name}
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    maxLength={32}
                    autoComplete='off'
                    aria-invalid={bad || undefined}
                    aria-describedby={`${id}-hint`}
                    onChange={(e) => {
                        save.reset()
                        setName(e.target.value)
                    }}
                />
                <span
                    id={`${id}-hint`}
                    className='k-hint'
                    role={bad ? 'alert' : undefined}
                >
                    {bad && <CircleX className='k-icon k-icon--sm' />}
                    {check.hint}
                </span>
            </div>
        </FormDialog>
    )
}

/** To another group: one where a device of a mover's name stays is offered, off, with the names taken there. */
function MoveDialog({
    ids,
    from,
    groups,
    devices,
    onClose,
    onDone,
}: {
    ids: string[]
    from: string
    groups: Group[]
    devices: Device[]
    onClose: () => void
    onDone: (to: string) => void
}) {
    const others = groups.filter((g) => g.name !== from).map((g) => ({group: g, taken: takenIn(g.name, ids, devices)}))
    const [to, setTo] = useState(others.find((o) => !o.taken.length)?.group.name ?? '')
    const move = useDraftEdit(
        () => editDevices({devices: ids, group: to}),
        t.moved(ids.length, to),
        () => onDone(to),
    )
    return (
        <FormDialog
            title={t.moveTitle(ids.map(nameOf))}
            description={t.moveDescription}
            submit={t.moveAction(to)}
            disabled={!to}
            pending={move.isPending}
            error={move.error}
            onSubmit={() => move.mutate()}
            onClose={onClose}
        >
            <RadioList
                label={t.group}
                value={to}
                onChange={setTo}
                options={others.map(({group: g, taken}) =>
                    taken.length
                        ? {value: g.name, label: g.name, hint: t.renaming.takenHere(taken), disabled: true}
                        : groupOption(g),
                )}
            />
            <div className='k-callout'>
                <TriangleAlert className='k-icon' />
                <span>
                    <strong>{t.moveWarningTitle}</strong> {t.moveWarning(to)}
                </span>
            </div>
        </FormDialog>
    )
}

type PoolsProps = {
    title: string
    submit: string
    ids: string[]
    /** The pools to tick, and those ticked at first: a device's own, edited whole. */
    offered: string[]
    initial: string[]
    /** Ticked pools are left, not joined. */
    leave?: boolean
    context: Context
    onClose: () => void
    onDone: () => void
}

function PoolsDialog({title, submit, ids, offered, initial, leave, context, onClose, onDone}: PoolsProps) {
    const [picked, setPicked] = useState(initial)
    const join = leave ? [] : picked.filter((p) => !initial.includes(p))
    const left = leave ? picked : initial.filter((p) => !picked.includes(p))
    const save = useDraftEdit(() => editDevices({devices: ids, join, leave: left}), en.pools.saved, onDone)
    const options = usePoolOptions(offered, context)
    return (
        <FormDialog
            size='sm'
            title={title}
            description={t.poolsDescription}
            submit={submit}
            disabled={!join.length && !left.length}
            pending={save.isPending}
            error={save.error}
            onSubmit={() => save.mutate()}
            onClose={onClose}
        >
            {offered.length ? (
                <CheckList label={en.pools.title}>
                    {options.map((p) => (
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
                <p className='k-hint'>{t.noPoolsYet}</p>
            )}
        </FormDialog>
    )
}

/** A new server group, to the draft: the header's primary on Groups, secondary where there is none yet. */
export function AddGroup({primary}: {primary?: boolean}) {
    const id = useId()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const queryClient = useQueryClient()
    const add = useMutation({
        mutationFn: () => addGroup(name.trim()),
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: t.groupAdded(name.trim()), tone: 'success'})
            setOpen(false)
            setName('')
        },
    })
    return (
        <DialogFrame
            open={open}
            onOpenChange={(o) => {
                setOpen(o)
                add.reset()
            }}
            trigger={
                <Button variant={primary ? 'primary' : 'secondary'}>
                    <Plus className='k-icon' />
                    {t.addGroup}
                </Button>
            }
            size='sm'
            title={t.addGroupTitle}
            description={t.addGroupDescription}
            onSubmit={(e) => {
                e.preventDefault()
                if (name.trim()) add.mutate()
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        className='ml-auto'
                        onClick={() => setOpen(false)}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        loading={add.isPending}
                        disabled={!name.trim()}
                    >
                        {t.addToDraft}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <div className='k-field'>
                    <label
                        className='k-label'
                        htmlFor={id}
                    >
                        {t.name}
                    </label>
                    <input
                        id={id}
                        className='k-input'
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        maxLength={16}
                        autoComplete='off'
                        autoFocus
                        aria-describedby={`${id}-hint`}
                    />
                    <span
                        id={`${id}-hint`}
                        className='k-hint'
                    >
                        {t.groupNameHint}
                    </span>
                </div>
                <Refused error={add.error} />
            </div>
        </DialogFrame>
    )
}

/** A new device: its name, checked as typed; its group, pools and desktop, picked. */
export function AddDevice(context: Context) {
    const {groups, pools, devices} = context
    const id = useId()
    const machines = (useQuery(machinesQuery).data ?? []).map((m) => m.name)
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [chosen, setGroup] = useState('')
    // The first group until one is picked: groups come and go while this stays mounted in the header.
    const group = chosen && groups.some((g) => g.name === chosen) ? chosen : (groups[0]?.name ?? '')
    const [desktop, setDesktop] = useState(false)
    const [picked, setPicked] = useState<string[]>([])
    const options = usePoolOptions(Object.keys(pools), context)
    const queryClient = useQueryClient()
    const reset = () => {
        setName('')
        setDesktop(false)
        setPicked([])
        add.reset()
    }
    const add = useMutation({
        mutationFn: () => addDevice({name: name.trim(), group: group || null, desktop, pools: picked}),
        onSuccess: async (device) => {
            await draftChanged(queryClient)
            toast({title: t.added(device.name), tone: 'success'})
            setOpen(false)
            reset()
        },
    })
    const check = checkName(name.trim(), {name: '', group}, devices, machines)
    const bad = !check.ok && !!name.trim()
    return (
        <DialogFrame
            open={open}
            onOpenChange={(o) => {
                setOpen(o)
                if (!o) reset()
            }}
            trigger={
                <Button variant='primary'>
                    <Plus className='k-icon' />
                    {t.addDevice}
                </Button>
            }
            size='md'
            title={t.addDeviceTitle}
            description={t.addDeviceDescription}
            note={t.toDraft}
            onSubmit={(e) => {
                e.preventDefault()
                if (check.ok) add.mutate()
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        onClick={() => setOpen(false)}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        loading={add.isPending}
                        disabled={!check.ok}
                    >
                        {t.addToDraft}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <div className={cn('k-field', bad && 'is-invalid')}>
                    <label
                        className='k-label'
                        htmlFor={id}
                    >
                        {t.name}
                    </label>
                    <input
                        id={id}
                        className='k-input'
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        maxLength={32}
                        autoComplete='off'
                        autoFocus
                        aria-invalid={bad || undefined}
                        aria-describedby={`${id}-hint`}
                    />
                    <span
                        id={`${id}-hint`}
                        className='k-hint'
                        role={bad ? 'alert' : undefined}
                    >
                        {bad && <CircleX className='k-icon k-icon--sm' />}
                        {name.trim() ? check.hint : t.nameHint}
                    </span>
                </div>
                {groups.length > 1 && (
                    <div className='k-field'>
                        <span className='k-label'>{t.group}</span>
                        <RadioList
                            label={t.group}
                            value={group}
                            onChange={setGroup}
                            options={groups.map(groupOption)}
                        />
                    </div>
                )}
                {options.length > 0 && (
                    <div className='k-field'>
                        <span className='k-label'>{en.pools.title}</span>
                        <CheckList label={en.pools.title}>
                            {options.map((p) => (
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
                        <span className='k-hint'>{t.inNoPool}</span>
                    </div>
                )}
                <div className='k-field-row k-field-row--end pb-0'>
                    <div className='k-field-row__text'>
                        <span className='k-field-row__label'>{t.desktop}</span>
                        <span className='k-hint'>{t.desktopHint}</span>
                    </div>
                    <Switch
                        aria-label={t.desktop}
                        checked={desktop}
                        onCheckedChange={setDesktop}
                    />
                </div>
                <Refused error={add.error} />
            </div>
        </DialogFrame>
    )
}
