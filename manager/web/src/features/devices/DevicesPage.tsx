import {
    Badge,
    Button,
    Card,
    CardAction,
    CardDescription,
    CardHeader,
    CardTitle,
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
    Input,
    PageHeader,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    Tooltip,
    TooltipContent,
    TooltipTrigger,
    type Tone,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    ArrowRightLeft,
    Boxes,
    Layers,
    Monitor,
    MoreHorizontal,
    Pencil,
    QrCode,
    RefreshCw,
    Search,
    Smartphone,
    TextCursorInput,
    Trash2,
    X,
} from 'lucide-react'
import {useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {Confirm} from '@/shared/ui/Confirm'

import {
    deviceLinks,
    devicesQuery,
    groupsQuery,
    poolsQuery,
    editGroup,
    removeGroup,
    type Device,
    type Group,
    type Links,
} from './api'
import {AddDevice, AddGroup, DeviceAction, type Action} from './DeviceDialogs'
import {LinksDialog} from './LinksDialog'
import {PoolsCard} from './PoolsCard'

const t = en.devices

const STATE_TONE: Record<Device['state'], Tone> = {
    live: 'success',
    added: 'info',
    changed: 'info',
    renewed: 'warning',
    revoked: 'danger',
}

/** The groups and their devices, read first: every edit is an action, from a row's menu or a selection's bar. */
export function DevicesPage() {
    const groups = useSuspenseQuery(groupsQuery).data
    const devices = useSuspenseQuery(devicesQuery).data
    const pools = useSuspenseQuery(poolsQuery).data
    const [query, setQuery] = useState('')
    const [selected, setSelected] = useState<string[]>([])
    const [action, setAction] = useState<Action | null>(null)
    const [links, setLinks] = useState<Links | null>(null)
    const stepUp = useStepUp()
    const showLinks = useMutation({
        mutationFn: (id: string) => stepUp(() => deviceLinks(id)),
        onSuccess: setLinks,
        onError: notifyError,
    })
    const q = query.trim().toLowerCase()
    const shown = q ? devices.filter((d) => d.name.includes(q) || d.pools.some((p) => p.includes(q))) : devices
    const context = {groups, pools, devices}

    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
                description={t.description}
                actions={
                    <>
                        <AddGroup />
                        {groups.length > 0 && <AddDevice {...context} />}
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
                <>
                    <div className='flex flex-wrap items-center gap-3'>
                        <div className='relative w-full max-w-80'>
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
                        <span className='text-sm text-(--mz-text-dim)'>
                            {t.count(devices.filter((d) => d.state !== 'revoked').length, groups.length)}
                        </span>
                    </div>
                    {groups.map((g) => {
                        const mine = shown.filter((d) => d.group === g.name)
                        if (q && !mine.length) return null
                        return (
                            <GroupSection
                                key={g.name}
                                group={g}
                                devices={mine}
                                selected={selected}
                                onSelect={setSelected}
                                onAction={setAction}
                                onLinks={(id) => showLinks.mutate(id)}
                                canMove={groups.length > 1}
                                pools={Object.keys(pools)}
                            />
                        )
                    })}
                    {q && !shown.length && <p className='text-sm text-(--mz-text-dim)'>{t.noMatch(query.trim())}</p>}
                </>
            )}
            <PoolsCard />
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

type GroupProps = {
    group: Group
    devices: Device[]
    selected: string[]
    onSelect: (selected: string[]) => void
    onAction: (action: Action) => void
    onLinks: (id: string) => void
    canMove: boolean
    pools: string[]
}

/** Names of machines, each a link to its page; or "none yet". */
function Machines({names}: {names: string[]}) {
    if (!names.length) return <span className='text-(--mz-text-muted)'>{t.noneYet}</span>
    return (
        <span className='flex flex-wrap gap-1'>
            {names.map((n) => (
                <Badge
                    key={n}
                    asChild
                    variant='outline'
                    className='font-mono hover:text-(--mz-primary-text)'
                >
                    <Link
                        to='/machines/$name'
                        params={{name: n}}
                    >
                        {n}
                    </Link>
                </Badge>
            ))}
        </span>
    )
}

function GroupSection({group, devices, selected, onSelect, onAction, onLinks, canMove, pools}: GroupProps) {
    const queryClient = useQueryClient()
    const remove = useMutation({
        mutationFn: () => removeGroup(group.name),
        onSuccess: () => draftChanged(queryClient),
        onError: notifyError,
    })
    const direct = useMutation({
        mutationFn: (value: boolean | null) => editGroup(group.name, value),
        onSuccess: () => draftChanged(queryClient),
        onError: notifyError,
    })
    const selectable = devices.filter((d) => d.state !== 'revoked').map((d) => d.id)
    const mine = selectable.filter((n) => selected.includes(n))
    const others = selected.filter((n) => !selectable.includes(n))
    const all = mine.length > 0 && mine.length === selectable.length
    const theirPools = pools.filter((p) => devices.some((d) => mine.includes(d.id) && d.pools.includes(p)))
    return (
        <Card
            role='region'
            aria-label={group.name}
            className='gap-0 overflow-hidden p-0'
        >
            <CardHeader className='px-5 py-4'>
                <CardTitle
                    role='heading'
                    aria-level={2}
                    className='flex items-center gap-2.5'
                >
                    <span className='grid size-7 place-items-center rounded-lg bg-(--mz-well) text-(--mz-text-dim)'>
                        <Boxes className='size-4' />
                    </span>
                    {group.name}
                    {!group.live && <Badge variant='outline'>{t.draft}</Badge>}
                    <span className='text-sm font-normal text-(--mz-text-dim)'>
                        {t.deviceCount(group.devices.length)}
                    </span>
                </CardTitle>
                <CardDescription>
                    <span className='mt-1 flex flex-wrap items-center gap-x-6 gap-y-2'>
                        <span className='flex items-center gap-2'>
                            {t.servers}
                            <Machines names={group.servers} />
                        </span>
                        <span className='flex items-center gap-2'>
                            {t.relays}
                            <Machines names={group.relays} />
                        </span>
                        <label className='flex items-center gap-2'>
                            {t.groupDirect}
                            <select
                                className='mz-input h-7 w-auto py-0 text-sm'
                                title={t.groupDirectHint}
                                value={group.direct == null ? '' : String(group.direct)}
                                disabled={direct.isPending}
                                onChange={(e) =>
                                    direct.mutate(e.target.value === '' ? null : e.target.value === 'true')
                                }
                            >
                                <option value=''>{t.groupDirectNetwork}</option>
                                <option value='true'>{t.groupDirectOn}</option>
                                <option value='false'>{t.groupDirectOff}</option>
                            </select>
                        </label>
                    </span>
                </CardDescription>
                {group.devices.length === 0 && (
                    <CardAction>
                        <Confirm
                            title={t.removeGroupTitle(group.name)}
                            description={t.removeGroupDescription}
                            action={t.removeGroup}
                            onConfirm={() => remove.mutate()}
                        />
                    </CardAction>
                )}
            </CardHeader>
            {mine.length > 0 && (
                <div
                    role='toolbar'
                    aria-label={t.bulk.label(group.name)}
                    className='flex flex-wrap items-center gap-2 border-t border-(--mz-border) bg-(--mz-primary)/6 px-5 py-2'
                >
                    <span className='mr-2 text-sm font-medium'>{t.bulk.selected(mine.length)}</span>
                    <Button
                        size='sm'
                        variant='secondary'
                        disabled={!canMove}
                        onClick={() => onAction({kind: 'move', ids: mine, from: group.name})}
                    >
                        <ArrowRightLeft />
                        {t.bulk.move}
                    </Button>
                    <Button
                        size='sm'
                        variant='secondary'
                        disabled={!pools.length}
                        onClick={() => onAction({kind: 'join', ids: mine})}
                    >
                        <Layers />
                        {t.bulk.join}
                    </Button>
                    <Button
                        size='sm'
                        variant='secondary'
                        disabled={!theirPools.length}
                        onClick={() => onAction({kind: 'leave', ids: mine, pools: theirPools})}
                    >
                        {t.bulk.leave}
                    </Button>
                    <Button
                        size='sm'
                        variant='ghost'
                        tone='danger'
                        onClick={() => onAction({kind: 'revoke', ids: mine})}
                    >
                        <Trash2 />
                        {t.bulk.revoke}
                    </Button>
                    <Button
                        size='sm'
                        variant='ghost'
                        className='ml-auto'
                        onClick={() => onSelect(others)}
                    >
                        <X />
                        {t.bulk.clear}
                    </Button>
                </div>
            )}
            {devices.length === 0 ? (
                <p className='border-t border-(--mz-border) px-5 py-4 text-sm text-(--mz-text-dim)'>{t.noDevices}</p>
            ) : (
                // Fixed columns, so every group's line up.
                <Table className='table-fixed'>
                    <TableHeader>
                        <TableRow>
                            <TableHead className='w-14 pl-5'>
                                <Checkbox
                                    aria-label={t.selectAll(group.name)}
                                    disabled={!selectable.length}
                                    checked={all ? true : mine.length ? 'indeterminate' : false}
                                    onCheckedChange={() => onSelect(all ? others : [...others, ...selectable])}
                                />
                            </TableHead>
                            <TableHead>{t.columns.device}</TableHead>
                            <TableHead className='w-[34%]'>{t.columns.pools}</TableHead>
                            <TableHead className='w-36'>{t.columns.state}</TableHead>
                            <TableHead className='w-16 pr-5'>
                                <span className='sr-only'>{t.columns.actions}</span>
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {devices.map((d) => (
                            <DeviceRow
                                key={d.id}
                                device={d}
                                checked={mine.includes(d.id)}
                                onCheck={(on) =>
                                    onSelect(on ? [...selected, d.id] : selected.filter((n) => n !== d.id))
                                }
                                onAction={onAction}
                                onLinks={() => onLinks(d.id)}
                                canMove={canMove}
                            />
                        ))}
                    </TableBody>
                </Table>
            )}
        </Card>
    )
}

type RowProps = {
    device: Device
    checked: boolean
    onCheck: (checked: boolean) => void
    onAction: (action: Action) => void
    onLinks: () => void
    canMove: boolean
}

function DeviceRow({device: d, checked, onCheck, onAction, onLinks, canMove}: RowProps) {
    const revoked = d.state === 'revoked'
    const Icon = d.desktop ? Monitor : Smartphone
    return (
        <TableRow
            data-state={checked ? 'selected' : undefined}
            className={revoked ? 'opacity-60' : undefined}
        >
            <TableCell className='pl-5'>
                {!revoked && (
                    <Checkbox
                        aria-label={t.select(d.name)}
                        checked={checked}
                        onCheckedChange={(on) => onCheck(on === true)}
                    />
                )}
            </TableCell>
            <TableCell>
                <div className='flex items-center gap-2.5'>
                    <Icon className='size-4 shrink-0 text-(--mz-text-dim)' />
                    <span className={`font-medium ${revoked ? 'line-through' : ''}`}>{d.name}</span>
                    {d.desktop && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Badge
                                    variant='outline'
                                    tabIndex={0}
                                >
                                    {t.desktop}
                                </Badge>
                            </TooltipTrigger>
                            <TooltipContent className='max-w-72'>{t.desktopHint}</TooltipContent>
                        </Tooltip>
                    )}
                </div>
                {d.warnings.map((w) => (
                    <p
                        key={w}
                        className='mt-1 pl-6.5 text-xs text-(--mz-warning-text)'
                    >
                        {w}
                    </p>
                ))}
            </TableCell>
            <TableCell>
                {d.pools.length ? (
                    <span className='flex flex-wrap gap-1'>
                        {d.pools.map((p) => (
                            <Badge
                                key={p}
                                variant='soft'
                            >
                                <Layers className='size-3' />
                                {p}
                            </Badge>
                        ))}
                    </span>
                ) : (
                    <span className='text-sm text-(--mz-text-muted)'>{t.noPools}</span>
                )}
            </TableCell>
            <TableCell>
                <StateBadge state={d.state} />
            </TableCell>
            <TableCell className='pr-5 text-right'>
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
                            <DropdownMenuItem onSelect={() => onAction({kind: 'edit', device: d})}>
                                <Pencil />
                                {t.edit}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                disabled={!canMove}
                                onSelect={() => onAction({kind: 'move', ids: [d.id], from: d.group})}
                            >
                                <ArrowRightLeft />
                                {t.move}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onAction({kind: 'pools', device: d})}>
                                <Layers />
                                {t.pools}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onAction({kind: 'rename', device: d})}>
                                <TextCursorInput />
                                {t.rename}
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

/** Live, or what the draft does to it, a dot before the word: one shape for every state. */
function StateBadge({state}: {state: Device['state']}) {
    const badge = (
        <Badge
            variant='soft'
            tone={STATE_TONE[state]}
            className='gap-1.5'
        >
            <span
                aria-hidden
                className='size-1.5 rounded-full bg-current'
            />
            {t.states[state]}
        </Badge>
    )
    if (state === 'live') return badge
    return (
        <Tooltip>
            <TooltipTrigger asChild>{badge}</TooltipTrigger>
            <TooltipContent>{t.pending}</TooltipContent>
        </Tooltip>
    )
}
