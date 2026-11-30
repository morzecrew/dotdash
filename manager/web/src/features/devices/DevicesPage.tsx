import {
    Badge,
    Button,
    Card,
    CardAction,
    CardDescription,
    CardHeader,
    CardTitle,
    Checkbox,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    Empty,
    EmptyActions,
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
    Field,
    Input,
    Label,
    PageHeader,
    Switch,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    toast,
    type Tone,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Boxes, Plus, QrCode, RefreshCw, Smartphone, Trash2} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {Confirm} from '@/shared/ui/Confirm'
import {FormError} from '@/shared/ui/FormError'

import {
    addDevice,
    addGroup,
    deviceLinks,
    devicesQuery,
    editDevice,
    groupsQuery,
    removeGroup,
    renewDevice,
    revokeDevice,
    type Device,
    type Group,
    type Links,
} from './api'
import {LinksDialog} from './LinksDialog'
import {PoolsCard} from './PoolsCard'

const t = en.devices

const STATE_TONE: Record<Device['state'], Tone | undefined> = {
    live: undefined,
    added: 'success',
    changed: 'info',
    renewed: 'warning',
    revoked: 'danger',
}

/** A draft edit: refreshes every read the draft feeds, and says what failed. */
function useDraftEdit<T>(run: (arg: T) => Promise<unknown>, done?: string) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: run,
        onSuccess: async () => {
            await draftChanged(queryClient)
            if (done) toast({title: done, tone: 'success'})
        },
        onError: notifyError,
    })
}

export function DevicesPage() {
    const groups = useSuspenseQuery(groupsQuery).data
    const devices = useSuspenseQuery(devicesQuery).data
    const [links, setLinks] = useState<Links | null>(null)
    const stepUp = useStepUp()
    const showLinks = useMutation({
        mutationFn: (name: string) => stepUp(() => deviceLinks(name)),
        onSuccess: setLinks,
        onError: notifyError,
    })

    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
                description={t.description}
                actions={
                    <>
                        <AddGroup />
                        {groups.length > 0 && <AddDevice groups={groups} />}
                    </>
                }
            />
            {groups.length === 0 ? (
                <Card>
                    <Empty>
                        <EmptyMedia>
                            <Boxes />
                        </EmptyMedia>
                        <EmptyTitle>{t.noGroups}</EmptyTitle>
                        <EmptyDescription>{t.noGroupsDescription}</EmptyDescription>
                        <EmptyActions>
                            <AddGroup />
                        </EmptyActions>
                    </Empty>
                </Card>
            ) : (
                groups.map((g) => (
                    <GroupCard
                        key={g.name}
                        group={g}
                        groups={groups}
                        devices={devices.filter((d) => d.group === g.name)}
                        onLinks={(name) => showLinks.mutate(name)}
                        loadingLinks={showLinks.isPending ? showLinks.variables : undefined}
                    />
                ))
            )}
            <PoolsCard />
            <LinksDialog
                links={links}
                onClose={() => setLinks(null)}
            />
        </div>
    )
}

type GroupProps = {
    group: Group
    groups: Group[]
    devices: Device[]
    onLinks: (name: string) => void
    loadingLinks?: string
}

function GroupCard({group, groups, devices, onLinks, loadingLinks}: GroupProps) {
    const remove = useDraftEdit(() => removeGroup(group.name))
    return (
        <Card className='p-0'>
            <CardHeader className='px-5 pt-5'>
                <CardTitle className='flex items-center gap-2'>
                    <Boxes className='size-4 text-(--mz-text-dim)' />
                    {group.name}
                    {!group.live && <Badge variant='outline'>{t.draft}</Badge>}
                </CardTitle>
                <CardDescription>
                    {t.servers(group.servers)} · {t.relays(group.relays)}
                </CardDescription>
                {group.devices.length === 0 && (
                    <CardAction>
                        <Confirm
                            title={t.removeGroupTitle(group.name)}
                            description={t.removeGroupDescription}
                            action={t.removeGroup}
                            onConfirm={() => remove.mutate(undefined)}
                        />
                    </CardAction>
                )}
            </CardHeader>
            {devices.length === 0 ? (
                <p className='px-5 pb-5 text-sm text-(--mz-text-dim)'>{t.noDevices}</p>
            ) : (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t.columns.device}</TableHead>
                            <TableHead>{t.columns.desktop}</TableHead>
                            <TableHead>{t.columns.pools}</TableHead>
                            <TableHead>{t.columns.state}</TableHead>
                            <TableHead className='text-right'>{t.columns.actions}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {devices.map((d) => (
                            <DeviceRow
                                key={d.name}
                                device={d}
                                groups={groups}
                                onLinks={() => onLinks(d.name)}
                                loadingLinks={loadingLinks === d.name}
                            />
                        ))}
                    </TableBody>
                </Table>
            )}
        </Card>
    )
}

type RowProps = {device: Device; groups: Group[]; onLinks: () => void; loadingLinks: boolean}

function DeviceRow({device: d, groups, onLinks, loadingLinks}: RowProps) {
    const edit = useDraftEdit((body: {group?: string; desktop?: boolean}) => editDevice(d.name, body))
    const renew = useDraftEdit(() => renewDevice(d.name))
    const revoke = useDraftEdit(() => revokeDevice(d.name))
    const revoked = d.state === 'revoked'
    return (
        <TableRow className={revoked ? 'opacity-60' : undefined}>
            <TableCell>
                <div className='flex items-center gap-2'>
                    <Smartphone className='size-4 shrink-0 text-(--mz-text-dim)' />
                    <span className={`font-medium ${revoked ? 'line-through' : ''}`}>{d.name}</span>
                </div>
                {d.warnings.map((w) => (
                    <p
                        key={w}
                        className='mt-1 text-xs text-(--mz-warning-text)'
                    >
                        {w}
                    </p>
                ))}
            </TableCell>
            <TableCell>
                <Switch
                    checked={d.desktop}
                    disabled={revoked || edit.isPending}
                    aria-label={`${t.desktop}: ${d.name}`}
                    onCheckedChange={(desktop) => edit.mutate({desktop})}
                />
            </TableCell>
            <TableCell>
                <span className='flex flex-wrap gap-1'>
                    {d.pools.length
                        ? d.pools.map((p) => (
                              <Badge
                                  key={p}
                                  variant='outline'
                              >
                                  {p}
                              </Badge>
                          ))
                        : en.common.none}
                </span>
            </TableCell>
            <TableCell>
                <Badge
                    variant='soft'
                    tone={STATE_TONE[d.state]}
                    title={d.state === 'live' ? undefined : t.pending}
                >
                    {t.states[d.state]}
                </Badge>
            </TableCell>
            <TableCell>
                {!revoked && (
                    <div className='flex items-center justify-end gap-1'>
                        {groups.length > 1 && (
                            // Native: Radix's Select writes a <style> element, which the service's CSP refuses.
                            <select
                                className='mz-input mz-input--sm w-auto'
                                aria-label={`${t.moveTo} ${d.name}`}
                                value={d.group}
                                disabled={edit.isPending}
                                onChange={(e) => edit.mutate({group: e.target.value})}
                            >
                                {groups.map((g) => (
                                    <option
                                        key={g.name}
                                        value={g.name}
                                    >
                                        {g.name}
                                    </option>
                                ))}
                            </select>
                        )}
                        <Button
                            variant='ghost'
                            size='sm'
                            loading={loadingLinks}
                            onClick={onLinks}
                        >
                            <QrCode />
                            {t.links}
                        </Button>
                        <Confirm
                            title={t.renewTitle(d.name)}
                            description={t.renewDescription}
                            action={t.renew}
                            tone='warning'
                            onConfirm={() => renew.mutate(undefined)}
                            trigger={
                                <Button
                                    variant='ghost'
                                    size='icon-sm'
                                    aria-label={`${t.renew} ${d.name}`}
                                    title={t.renew}
                                >
                                    <RefreshCw />
                                </Button>
                            }
                        />
                        <Confirm
                            title={t.revokeTitle(d.name)}
                            description={t.revokeDescription}
                            action={t.revoke}
                            onConfirm={() => revoke.mutate(undefined)}
                            trigger={
                                <Button
                                    variant='ghost'
                                    size='icon-sm'
                                    tone='danger'
                                    aria-label={`${t.revoke} ${d.name}`}
                                    title={t.revoke}
                                >
                                    <Trash2 />
                                </Button>
                            }
                        />
                    </div>
                )}
            </TableCell>
        </TableRow>
    )
}

function AddGroup() {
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

function AddDevice({groups}: {groups: Group[]}) {
    const id = useId()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [group, setGroup] = useState(groups[0]?.name ?? '')
    const [desktop, setDesktop] = useState(false)
    const queryClient = useQueryClient()
    const add = useMutation({
        mutationFn: () => addDevice(name.trim(), group || null, desktop),
        onSuccess: async (device) => {
            await draftChanged(queryClient)
            toast({title: t.added(device.name), tone: 'success'})
            setOpen(false)
            setName('')
            setDesktop(false)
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
            <DialogContent size='sm'>
                <DialogHeader>
                    <DialogTitle>{t.addDevice}</DialogTitle>
                    <DialogDescription>{t.description}</DialogDescription>
                </DialogHeader>
                <form
                    className='flex flex-col gap-4'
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
                    </Field>
                    {groups.length > 1 && (
                        <Field>
                            <Label htmlFor={`${id}-group`}>{t.group}</Label>
                            <select
                                id={`${id}-group`}
                                className='mz-input'
                                value={group}
                                onChange={(e) => setGroup(e.target.value)}
                            >
                                {groups.map((g) => (
                                    <option
                                        key={g.name}
                                        value={g.name}
                                    >
                                        {g.name}
                                    </option>
                                ))}
                            </select>
                        </Field>
                    )}
                    <div className='flex items-start gap-2'>
                        <Checkbox
                            id={`${id}-desktop`}
                            checked={desktop}
                            onCheckedChange={(on) => setDesktop(on === true)}
                        />
                        <div className='flex flex-col'>
                            <Label htmlFor={`${id}-desktop`}>{t.desktop}</Label>
                            <span className='text-xs text-(--mz-text-dim)'>{t.desktopHint}</span>
                        </div>
                    </div>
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
