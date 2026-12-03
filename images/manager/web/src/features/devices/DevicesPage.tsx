import {
    Button,
    Card,
    Checkbox,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    Empty,
    EmptyActions,
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
    InfoTip,
    Input,
    Label,
    PageHeader,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    Tabs,
    TabsList,
    TabsTrigger,
    toast,
    ToggleGroup,
    ToggleGroupItem,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {getRouteApi} from '@tanstack/react-router'
import {
    ArrowRightLeft,
    Boxes,
    Check,
    Layers,
    Monitor,
    MoreHorizontal,
    Pencil,
    Plus,
    QrCode,
    RefreshCw,
    Search,
    Smartphone,
    TextCursorInput,
    Trash2,
    X,
} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {machinesQuery} from '@/features/machines/api'
import {draftChanged} from '@/features/network/api'
import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {StatusText, type StatusTone} from '@/shared/ui/status'

import {
    deviceLinks,
    devicesQuery,
    groupsQuery,
    poolsQuery,
    renameDevice,
    type Device,
    type Group,
    type Links,
} from './api'
import {AddDevice, AddGroup, DeviceAction, type Action} from './DeviceDialogs'
import {GroupsTab} from './GroupsTab'
import {LinksDialog} from './LinksDialog'
import {PoolsTab} from './PoolsTab'
import {checkName} from './rename'

const t = en.devices

type Tab = 'devices' | 'pools' | 'groups'
type DevicesSearch = {tab?: Exclude<Tab, 'devices'>}

/** The tab, in the URL so a link or Back lands on it; devices, the first, by default. */
export function readSearch(s: Record<string, unknown>): DevicesSearch {
    return {tab: s.tab === 'pools' || s.tab === 'groups' ? s.tab : undefined}
}

const route = getRouteApi('/_app/devices')

const STATE_TONE: Record<Device['state'], StatusTone> = {
    live: 'ok',
    added: 'info',
    changed: 'info',
    renewed: 'warn',
    renamed: 'info',
    moved: 'warn',
    revoked: 'bad',
}

/** Devices, pools and server groups, a tab each: devices first, since they are what changes most. */
export function DevicesPage() {
    const groups = useSuspenseQuery(groupsQuery).data
    const devices = useSuspenseQuery(devicesQuery).data
    const pools = useSuspenseQuery(poolsQuery).data
    const tab: Tab = route.useSearch().tab ?? 'devices'
    const navigate = route.useNavigate()
    // undefined: no pool editor open; null: a new pool's.
    const [editing, setEditing] = useState<string | null | undefined>(undefined)
    const kept = devices.filter((d) => d.state !== 'revoked')
    const drafted = devices.filter((d) => d.state !== 'live').length
    const pooled = new Set(Object.values(pools).flat())
    const context = {groups, pools, devices}

    return (
        <div className='flex flex-col gap-5'>
            <PageHeader
                as='h1'
                title={t.title}
                description={
                    tab === 'pools'
                        ? en.pools.count(
                              Object.keys(pools).length,
                              kept.filter((d) => pooled.has(d.id)).length,
                              kept.length,
                          )
                        : [t.count(kept.length, groups.length), drafted > 0 && t.drafted(drafted)]
                              .filter(Boolean)
                              .join(' · ')
                }
                actions={
                    tab === 'devices' ? (
                        groups.length > 0 && <AddDevice {...context} />
                    ) : tab === 'pools' ? (
                        <Button onClick={() => setEditing(null)}>
                            <Plus />
                            {en.pools.add}
                        </Button>
                    ) : (
                        <AddGroup />
                    )
                }
            />
            <Tabs
                value={tab}
                onValueChange={(v) =>
                    void navigate({search: {tab: v === 'devices' ? undefined : (v as DevicesSearch['tab'])}})
                }
            >
                <TabsList
                    variant='line'
                    aria-label={t.sections}
                >
                    <TabsTrigger
                        value='devices'
                        count={kept.length}
                    >
                        {t.tabs.devices}
                    </TabsTrigger>
                    <TabsTrigger
                        value='pools'
                        count={Object.keys(pools).length}
                    >
                        {t.tabs.pools}
                    </TabsTrigger>
                    <TabsTrigger
                        value='groups'
                        count={groups.length}
                    >
                        {t.tabs.groups}
                    </TabsTrigger>
                </TabsList>
            </Tabs>
            {tab === 'devices' && <DevicesTab />}
            {tab === 'pools' && (
                <PoolsTab
                    editing={editing}
                    onEdit={setEditing}
                />
            )}
            {tab === 'groups' && <GroupsTab />}
        </div>
    )
}

/** Every group's devices in one table, filtered by group or by what the draft changed; every edit an action. */
function DevicesTab() {
    const groups = useSuspenseQuery(groupsQuery).data
    const devices = useSuspenseQuery(devicesQuery).data
    const pools = useSuspenseQuery(poolsQuery).data
    const [query, setQuery] = useState('')
    const [filter, setFilter] = useState('all')
    const [selected, setSelected] = useState<string[]>([])
    const [renaming, setRenaming] = useState<string | null>(null)
    const [action, setAction] = useState<Action | null>(null)
    const [links, setLinks] = useState<Links | null>(null)
    const stepUp = useStepUp()
    const showLinks = useMutation({
        mutationFn: (id: string) => stepUp(() => deviceLinks(id)),
        onSuccess: setLinks,
        onError: notifyError,
    })
    const context = {groups, pools, devices}

    if (!groups.length)
        return (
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
        )

    const q = query.trim().toLowerCase()
    const inFilter = (d: Device) =>
        filter === 'all' || (filter === 'draft' ? d.state !== 'live' : d.group === filter.slice('group:'.length))
    const shown = devices.filter((d) => inFilter(d) && (!q || d.name.includes(q) || d.pools.some((p) => p.includes(q))))
    const selectable = shown.filter((d) => d.state !== 'revoked').map((d) => d.id)
    const mine = selected.filter((id) => selectable.includes(id))
    const all = mine.length > 0 && mine.length === selectable.length
    const picked = devices.filter((d) => mine.includes(d.id))
    const theirPools = Object.keys(pools).filter((p) => picked.some((d) => d.pools.includes(p)))
    const fromGroups = [...new Set(picked.map((d) => d.group))]
    const counted = (n: number) => <span className='tabular-nums opacity-60'>{n}</span>

    return (
        <div className='flex flex-col gap-3'>
            <div className='flex flex-wrap items-center gap-3'>
                <div className='relative w-full max-w-72'>
                    <Search className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-(--mz-text-dim)' />
                    <Input
                        type='search'
                        aria-label={t.search}
                        placeholder={t.search}
                        className='pl-9'
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </div>
                <ToggleGroup
                    type='single'
                    appearance='spaced'
                    size='sm'
                    aria-label={t.filter}
                    value={filter}
                    onValueChange={(v) => setFilter(v || 'all')}
                >
                    <ToggleGroupItem value='all'>
                        {t.all} {counted(devices.length)}
                    </ToggleGroupItem>
                    {groups.length > 1 &&
                        groups.map((g) => (
                            <ToggleGroupItem
                                key={g.name}
                                value={`group:${g.name}`}
                            >
                                {g.name} {counted(devices.filter((d) => d.group === g.name).length)}
                            </ToggleGroupItem>
                        ))}
                    {devices.some((d) => d.state !== 'live') && (
                        <ToggleGroupItem value='draft'>
                            {t.inDraft} {counted(devices.filter((d) => d.state !== 'live').length)}
                        </ToggleGroupItem>
                    )}
                </ToggleGroup>
            </div>
            <Card className='gap-0 overflow-hidden p-0'>
                {mine.length > 0 && (
                    <div
                        role='toolbar'
                        aria-label={t.bulk.label}
                        className='flex flex-wrap items-center gap-2 border-b border-(--mz-border) bg-(--mz-primary)/6 px-4 py-2'
                    >
                        <span className='mr-2 text-sm font-medium'>{t.bulk.selected(mine.length)}</span>
                        <Button
                            size='sm'
                            variant='secondary'
                            disabled={groups.length < 2}
                            onClick={() =>
                                setAction({
                                    kind: 'move',
                                    ids: mine,
                                    from: fromGroups.length === 1 ? (fromGroups[0] ?? '') : '',
                                })
                            }
                        >
                            <ArrowRightLeft />
                            {t.bulk.move}
                        </Button>
                        <Button
                            size='sm'
                            variant='secondary'
                            disabled={!Object.keys(pools).length}
                            onClick={() => setAction({kind: 'join', ids: mine})}
                        >
                            <Layers />
                            {t.bulk.join}
                        </Button>
                        <Button
                            size='sm'
                            variant='secondary'
                            disabled={!theirPools.length}
                            onClick={() => setAction({kind: 'leave', ids: mine, pools: theirPools})}
                        >
                            {t.bulk.leave}
                        </Button>
                        <Button
                            size='sm'
                            variant='ghost'
                            tone='danger'
                            onClick={() => setAction({kind: 'revoke', ids: mine})}
                        >
                            <Trash2 />
                            {t.bulk.revoke}
                        </Button>
                        <Button
                            size='sm'
                            variant='ghost'
                            className='ml-auto'
                            onClick={() => setSelected([])}
                        >
                            <X />
                            {t.bulk.clear}
                        </Button>
                    </div>
                )}
                {shown.length === 0 ? (
                    <p className='px-5 py-4 text-sm text-(--mz-text-dim)'>
                        {q ? t.noMatch(query.trim()) : t.noDevices}
                    </p>
                ) : (
                    <div className='overflow-x-auto'>
                        <Table className='min-w-[44rem] table-fixed'>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className='w-12 pl-4'>
                                        <Checkbox
                                            aria-label={t.selectAll}
                                            disabled={!selectable.length}
                                            checked={all ? true : mine.length ? 'indeterminate' : false}
                                            onCheckedChange={() => setSelected(all ? [] : selectable)}
                                        />
                                    </TableHead>
                                    <TableHead>{t.columns.device}</TableHead>
                                    <TableHead className='w-32'>{t.columns.group}</TableHead>
                                    <TableHead className='w-[26%]'>{t.columns.pools}</TableHead>
                                    <TableHead className='w-32'>{t.columns.state}</TableHead>
                                    <TableHead className='w-14 pr-4'>
                                        <span className='sr-only'>{t.columns.actions}</span>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {shown.map((d) => (
                                    <DeviceRow
                                        key={d.id}
                                        device={d}
                                        checked={mine.includes(d.id)}
                                        onCheck={(on) =>
                                            setSelected(on ? [...mine, d.id] : mine.filter((n) => n !== d.id))
                                        }
                                        renaming={renaming === d.id}
                                        onRename={(on) => setRenaming(on ? d.id : null)}
                                        onRenamed={() => {
                                            setRenaming(null)
                                            setSelected((was) => was.filter((n) => n !== d.id))
                                        }}
                                        onAction={setAction}
                                        onLinks={() => showLinks.mutate(d.id)}
                                        groups={groups}
                                    />
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                )}
            </Card>
            <DeviceAction
                {...context}
                action={action}
                onClose={() => setAction(null)}
                onDone={(ids) => setSelected((was) => was.filter((n) => !ids.includes(n)))}
            />
            <LinksDialog
                links={links}
                onClose={() => setLinks(null)}
            />
        </div>
    )
}

type RowProps = {
    device: Device
    checked: boolean
    onCheck: (checked: boolean) => void
    renaming: boolean
    onRename: (on: boolean) => void
    onRenamed: () => void
    onAction: (action: Action) => void
    onLinks: () => void
    groups: Group[]
}

function DeviceRow({device: d, checked, onCheck, renaming, onRename, onRenamed, onAction, onLinks, groups}: RowProps) {
    const revoked = d.state === 'revoked'
    const Icon = d.desktop ? Monitor : Smartphone
    return (
        <TableRow
            data-state={checked ? 'selected' : undefined}
            className={revoked ? 'opacity-60' : undefined}
        >
            <TableCell className='pl-4 align-top'>
                {!revoked && (
                    <Checkbox
                        aria-label={t.select(d.name)}
                        checked={checked}
                        onCheckedChange={(on) => onCheck(on === true)}
                    />
                )}
            </TableCell>
            <TableCell className='align-top'>
                {renaming ? (
                    <RenameField
                        device={d}
                        onCancel={() => onRename(false)}
                        onDone={onRenamed}
                    />
                ) : (
                    <div className='flex items-center gap-2.5'>
                        {/* A phone is the usual; only a desktop is said. */}
                        <Icon
                            aria-label={d.desktop ? t.desktop : undefined}
                            aria-hidden={!d.desktop}
                            className='size-4 shrink-0 text-(--mz-text-dim)'
                        />
                        <span className={`truncate font-medium ${revoked ? 'line-through' : ''}`}>{d.name}</span>
                        {d.was && <span className='truncate text-xs text-(--mz-text-muted)'>{t.was(d.was)}</span>}
                        {d.state !== 'live' && (
                            <span
                                title={t.pending}
                                className='size-1.5 shrink-0 rounded-full bg-(--mz-primary)'
                            >
                                <span className='sr-only'>{t.pending}</span>
                            </span>
                        )}
                    </div>
                )}
                {d.warnings.map((w) => (
                    <p
                        key={w}
                        className='mt-1 pl-6.5 text-xs text-(--mz-warning-text)'
                    >
                        {w}
                    </p>
                ))}
            </TableCell>
            <TableCell className='align-top text-sm'>{d.group}</TableCell>
            <TableCell className='align-top text-sm'>
                {d.pools.length ? d.pools.join(', ') : <span className='text-(--mz-text-muted)'>{t.noPools}</span>}
            </TableCell>
            <TableCell className='align-top text-sm'>
                <StatusText tone={STATE_TONE[d.state]}>{t.states[d.state]}</StatusText>
            </TableCell>
            <TableCell className='pr-4 text-right align-top'>
                {!revoked && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant='ghost'
                                size='icon-sm'
                                aria-label={t.actionsFor(d.name)}
                            >
                                <MoreHorizontal />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align='end'
                            className='min-w-48'
                        >
                            <DropdownMenuItem onSelect={onLinks}>
                                <QrCode />
                                {t.links}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onRename(true)}>
                                <TextCursorInput />
                                {t.rename}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                disabled={groups.length < 2}
                                onSelect={() => onAction({kind: 'move', ids: [d.id], from: d.group})}
                            >
                                <ArrowRightLeft />
                                {t.move}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onAction({kind: 'pools', device: d})}>
                                <Layers />
                                {t.pools}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onAction({kind: 'edit', device: d})}>
                                <Pencil />
                                {t.edit}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={() => onAction({kind: 'renew', device: d})}>
                                <RefreshCw />
                                {t.renew}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                variant='destructive'
                                onSelect={() => onAction({kind: 'revoke', ids: [d.id]})}
                            >
                                <Trash2 />
                                {t.revoke}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </TableCell>
        </TableRow>
    )
}

/** A device's name, typed in place: checked as it is typed, saved with Enter, given up with Escape. */
function RenameField({device, onCancel, onDone}: {device: Device; onCancel: () => void; onDone: () => void}) {
    const id = useId()
    const devices = useSuspenseQuery(devicesQuery).data
    // Machines' names are the roster's too; the server checks again either way.
    const machines = (useQuery(machinesQuery).data ?? []).map((m) => m.name)
    const [name, setName] = useState(device.name)
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () => renameDevice(device.id, name.trim()),
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: t.renamed(device.name, name.trim()), tone: 'success'})
            onDone()
        },
    })
    const check = checkName(name.trim(), device, devices, machines)
    const bad = !check.ok && name.trim() !== device.name
    return (
        <form
            className='flex flex-col gap-1'
            onSubmit={(e) => {
                e.preventDefault()
                if (check.ok) save.mutate()
            }}
        >
            <div className='flex items-center gap-1.5'>
                <Label
                    htmlFor={id}
                    className='sr-only'
                >
                    {t.renaming.label(device.name)}
                </Label>
                <Input
                    id={id}
                    inputSize='sm'
                    className='max-w-56 font-medium'
                    value={name}
                    autoFocus
                    maxLength={32}
                    aria-invalid={bad || !!save.error || undefined}
                    aria-describedby={`${id}-hint`}
                    onChange={(e) => {
                        save.reset()
                        setName(e.target.value)
                    }}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                            e.preventDefault()
                            onCancel()
                        }
                    }}
                />
                <Button
                    type='submit'
                    size='icon-sm'
                    aria-label={t.renaming.save}
                    disabled={!check.ok}
                    loading={save.isPending}
                >
                    <Check />
                </Button>
                <Button
                    type='button'
                    variant='ghost'
                    size='icon-sm'
                    aria-label={t.renaming.cancel}
                    onClick={onCancel}
                >
                    <X />
                </Button>
                <InfoTip
                    about={t.renaming.about}
                    size='sm'
                >
                    {t.renaming.kept}
                </InfoTip>
            </div>
            <p
                id={`${id}-hint`}
                role={bad || save.error ? 'alert' : undefined}
                className={`text-xs ${bad || save.error ? 'text-(--mz-danger-text)' : 'text-(--mz-text-dim)'}`}
            >
                {save.error ? errorText(save.error) : check.hint}
            </p>
        </form>
    )
}
