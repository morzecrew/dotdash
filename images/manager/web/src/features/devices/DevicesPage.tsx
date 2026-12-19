import {cn, DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {getRouteApi} from '@tanstack/react-router'
import {
    ArrowRightLeft,
    BellOff,
    Boxes,
    Check,
    ChevronDown,
    Ellipsis,
    Layers,
    ListChecks,
    LogOut,
    Monitor,
    Pencil,
    Plus,
    QrCode,
    RefreshCw,
    Search,
    Smartphone,
    Trash2,
    TriangleAlert,
} from 'lucide-react'
import {Fragment, useEffect, useRef, useState, type ReactNode} from 'react'

import {draftChanged} from '@/features/network/api'
import {errorText, isCode} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card} from '@/shared/ui/Card'
import {EmptyState} from '@/shared/ui/EmptyState'
import {MenuContent, MenuItem, MenuLabel, MenuSeparator} from '@/shared/ui/Menu'
import {MultiPicker} from '@/shared/ui/Picker'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {Tabs} from '@/shared/ui/Tabs'
import {Hint, Tip} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'

import {devicesQuery, groupsQuery, keepDevice, poolsQuery, useDismissDevice, type Device} from './api'
import {AddDevice, AddGroup, DeviceAction, type Action} from './DeviceDialogs'
import './devices.css'
import {GroupsTab} from './GroupsTab'
import {PoolsTab} from './PoolsTab'

const t = en.devices

type Tab = 'devices' | 'pools' | 'groups'
/** `group`: on Devices, the groups shown, comma-separated (a group's name has no comma), none for every group; on
 * Groups, the one open in its modal. */
type DevicesSearch = {tab?: Exclude<Tab, 'devices'>; group?: string}

/** The tab and the groups shown, in the URL so a link or Back lands on them; devices, the first, by default. */
export function readSearch(s: Record<string, unknown>): DevicesSearch {
    return {
        tab: s.tab === 'pools' || s.tab === 'groups' ? s.tab : undefined,
        group: typeof s.group === 'string' && s.group ? s.group : undefined,
    }
}

const route = getRouteApi('/_app/devices')

/** A status sentence's parts, joined by the kit's muted dot. */
export const sentence = (parts: ReactNode[]) =>
    parts.filter(Boolean).map((p, i) => (
        <Fragment key={i}>
            {i > 0 && <span className='k-sep'>·</span>}
            {p}
        </Fragment>
    ))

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
    const names = Object.keys(pools)

    const status =
        tab === 'pools'
            ? sentence([
                  en.pools.count(names.length),
                  names.length > 0 && en.pools.inOne(kept.filter((d) => pooled.has(d.id)).length, kept.length),
              ])
            : tab === 'groups'
              ? sentence([t.groupCount(groups.length), t.deviceCount(kept.length)])
              : sentence([t.count(kept.length, groups.length), drafted > 0 && t.drafted(drafted)])

    return (
        <>
            <div className='k-page-header'>
                <div className='k-page-header__body'>
                    <h1 className='k-page-header__title'>{t.title}</h1>
                    <p className='k-page-header__status'>{status}</p>
                </div>
                <div className='k-page-header__actions'>
                    {tab === 'devices' && groups.length > 0 && (
                        <AddDevice
                            groups={groups}
                            pools={pools}
                            devices={devices}
                        />
                    )}
                    {tab === 'pools' && (
                        <Button
                            variant='primary'
                            onClick={() => setEditing(null)}
                        >
                            <Plus className='k-icon' />
                            {en.pools.add}
                        </Button>
                    )}
                    {tab === 'groups' && <AddGroup primary />}
                </div>
            </div>
            <Tabs
                aria-label={t.sections}
                value={tab}
                onChange={(v) => void navigate({search: {tab: v === 'devices' ? undefined : v}})}
                tabs={[
                    {value: 'devices', label: t.tabs.devices, count: kept.length},
                    {value: 'pools', label: t.tabs.pools, count: names.length},
                    {value: 'groups', label: t.tabs.groups, count: groups.length},
                ]}
            />
            {tab === 'devices' && <DevicesTab />}
            {tab === 'pools' && (
                <PoolsTab
                    editing={editing}
                    onEdit={setEditing}
                />
            )}
            {tab === 'groups' && <GroupsTab />}
        </>
    )
}

/** What the draft does to a device's links at Publish, from its state alone: amber only where it needs new ones. */
function LinkState({device: d}: {device: Device}) {
    switch (d.state) {
        case 'live':
        case 'changed':
            return <>{t.linkState.live}</>
        case 'renamed':
            return <Tip content={t.linkState.keptHint}>{t.linkState.kept}</Tip>
        case 'added':
            return <span className='k-muted'>{t.linkState.after}</span>
        case 'moved':
        case 'renewed':
            return (
                <StatusText
                    tone='warn'
                    icon
                >
                    {t.linkState.renew}
                </StatusText>
            )
        case 'revoked':
            return <span className='k-status k-status--bad'>{t.linkState.stop}</span>
    }
}

/** The one draft tag a device carries, after its name (and the name it had, renamed); live carries none. */
function DraftTag({device: d}: {device: Device}) {
    const was = d.was && <span className='k-device__was'>{t.was(d.was)}</span>
    switch (d.state) {
        case 'live':
            return null
        case 'renamed':
            return (
                <>
                    {was}
                    <Tag tone='info'>{t.states.renamed}</Tag>
                </>
            )
        case 'moved':
            return (
                <>
                    {was}
                    <Tag tone='draft'>{t.movingFrom(d.from ?? '')}</Tag>
                </>
            )
        case 'revoked':
            return <Tag tone='bad'>{t.states.revoked}</Tag>
        default:
            return <Tag tone='draft'>{t.states[d.state]}</Tag>
    }
}

function DeviceCell({device: d}: {device: Device}) {
    const Icon = d.desktop ? Monitor : Smartphone
    const meta = [d.desktop && t.desktop, d.state === 'revoked' && t.stopsOncePublished].filter(Boolean).join(' · ')
    return (
        <div className='k-device'>
            <span className='k-device__glyph'>
                <Icon className='k-icon' />
            </span>
            <div className='k-device__text'>
                <span className='k-device__line'>
                    <span className='k-device__name'>{d.name}</span>
                    <DraftTag device={d} />
                </span>
                {meta && <span className='k-device__meta'>{meta}</span>}
                {d.warnings.map((w) => (
                    <Tip
                        key={w}
                        content={w}
                        className='k-device__warn'
                    >
                        <TriangleAlert className='k-icon' />
                        <span className='k-device__warn-text'>{w}</span>
                    </Tip>
                ))}
            </div>
        </div>
    )
}

const Pools = ({device: d}: {device: Device}) =>
    d.pools.length ? <>{d.pools.join(', ')}</> : <span className='k-muted'>{t.noPools}</span>

/**
 * Every group's devices in one table, filtered by name, group, pool or the draft; every edit behind an action. It only
 * reads until Select: then each row has a box, and the bar acts on those ticked until Done.
 */
function DevicesTab() {
    const groups = useSuspenseQuery(groupsQuery).data
    const devices = useSuspenseQuery(devicesQuery).data
    const pools = useSuspenseQuery(poolsQuery).data
    const navigate = route.useNavigate()
    const names = groups.map((g) => g.name)
    const asked =
        route
            .useSearch()
            .group?.split(',')
            .filter((g) => names.includes(g)) ?? []
    // Every group unless the URL names some that exist.
    const chosen = asked.length && groups.length > 1 ? asked : names
    const [query, setQuery] = useState('')
    // A pool's name, '' for in none, or null for any.
    const [pool, setPool] = useState<string | null>(null)
    const [draftOnly, setDraftOnly] = useState(false)
    // null: reading, no boxes; a list, even empty: selecting.
    const [selected, setSelected] = useState<string[] | null>(null)
    const [action, setAction] = useState<Action | null>(null)
    const toggle = useRef<HTMLButtonElement>(null)
    const queryClient = useQueryClient()
    const keep = useMutation({
        mutationFn: (d: Device) => keepDevice(d.id),
        onSuccess: async (_, d) => {
            await draftChanged(queryClient)
            toast({title: t.keptBack(d.name), tone: 'success'})
        },
        onError: async (error) => {
            // The list was out of date: say why Keep did nothing, and show it as it is now.
            const said = isCode(error, 'manager.not_revoked')
                ? t.keepRefused.notRevoked
                : isCode(error, 'manager.no_device')
                  ? t.keepRefused.noDevice
                  : errorText(error)
            toast({title: said, tone: 'danger'})
            await draftChanged(queryClient)
        },
    })

    const selecting = selected !== null
    // Back to reading, the selection gone, and focus on Select, where the keyboard left it.
    const done = () => {
        setSelected(null)
        toggle.current?.focus()
    }

    // Esc leaves selecting, as the bar's Done does.
    useEffect(() => {
        if (!selecting || action) return
        const esc = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return
            setSelected(null)
            toggle.current?.focus()
        }
        window.addEventListener('keydown', esc)
        return () => window.removeEventListener('keydown', esc)
    }, [selecting, action])

    if (!groups.length)
        return (
            <Card className='mt-6'>
                <EmptyState
                    icon={Boxes}
                    title={t.noGroups}
                    actions={<AddGroup />}
                >
                    {t.noGroupsDescription}
                </EmptyState>
            </Card>
        )

    const q = query.trim().toLowerCase()
    const drafted = devices.filter((d) => d.state !== 'live').length
    const shown = devices.filter(
        (d) =>
            chosen.includes(d.group) &&
            (pool === null || (pool === '' ? !d.pools.length : d.pools.includes(pool))) &&
            (!draftOnly || d.state !== 'live') &&
            (!q || d.name.includes(q) || d.pools.some((p) => p.includes(q))),
    )
    const staying = shown.filter((d) => d.state !== 'revoked')
    const leaving = shown.filter((d) => d.state === 'revoked')
    const selectable = staying.map((d) => d.id)
    const mine = (selected ?? []).filter((id) => selectable.includes(id))
    const all = mine.length > 0 && mine.length === selectable.length
    const picked = devices.filter((d) => mine.includes(d.id))
    const theirPools = Object.keys(pools).filter((p) => picked.some((d) => d.pools.includes(p)))
    const fromGroups = [...new Set(picked.map((d) => d.group))]
    const filtered = !!q || chosen.length < names.length || pool !== null || draftOnly
    const clear = () => {
        setQuery('')
        setPool(null)
        setDraftOnly(false)
        void navigate({search: {}})
    }
    const counted = (g: string) => devices.filter((d) => d.state !== 'revoked' && d.group === g).length

    return (
        <>
            <div
                className='k-toolbar'
                role='search'
            >
                <div className='k-input-icon'>
                    <Search className='k-icon' />
                    <input
                        type='search'
                        className='k-input'
                        aria-label={t.search}
                        placeholder={t.search}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </div>
                {groups.length > 1 && (
                    <MultiPicker
                        aria-label={t.group}
                        all={t.allGroups}
                        value={chosen}
                        onChange={(v) =>
                            void navigate({search: {group: v.length === names.length ? undefined : v.join(',')}})
                        }
                        options={groups.map((g) => ({value: g.name, count: counted(g.name)}))}
                    />
                )}
                {Object.keys(pools).length > 0 && (
                    <PoolFilter
                        value={pool}
                        onChange={setPool}
                    />
                )}
                {drafted > 0 && (
                    <button
                        type='button'
                        className='k-chip'
                        aria-pressed={draftOnly}
                        onClick={() => setDraftOnly(!draftOnly)}
                    >
                        {t.inDraft} <span className='k-seg__count'>{drafted}</span>
                    </button>
                )}
                {devices.some((d) => d.state !== 'revoked') && (
                    <Button
                        ref={toggle}
                        variant='ghost'
                        size='sm'
                        className='k-select-toggle'
                        aria-pressed={selecting}
                        onClick={() => setSelected(selecting ? null : [])}
                    >
                        <ListChecks className='k-icon' />
                        {t.selectMode}
                    </Button>
                )}
            </div>
            <Card>
                <div className='k-table-wrap'>
                    <table className='k-table'>
                        <colgroup>
                            {selecting && <col className='k-table__check' />}
                            <col />
                            <col style={{width: 120}} />
                            <col style={{width: 180}} />
                            <col style={{width: 200}} />
                            <col className='k-table__actions' />
                        </colgroup>
                        <thead>
                            <tr>
                                {selecting && (
                                    <th scope='col'>
                                        <input
                                            type='checkbox'
                                            className='k-check'
                                            aria-label={t.selectAll}
                                            disabled={!selectable.length}
                                            checked={all}
                                            ref={(el) => {
                                                if (el) el.indeterminate = mine.length > 0 && !all
                                            }}
                                            onChange={() => setSelected(all ? [] : selectable)}
                                        />
                                    </th>
                                )}
                                <th scope='col'>{t.columns.device}</th>
                                <th scope='col'>{t.columns.group}</th>
                                <th scope='col'>{t.columns.pools}</th>
                                <th scope='col'>{t.columns.links}</th>
                                <th scope='col'>
                                    <span className='sr-only'>{t.columns.actions}</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {staying.map((d) => (
                                <tr
                                    key={d.id}
                                    className={cn(mine.includes(d.id) && 'is-selected')}
                                >
                                    {selecting && (
                                        <td>
                                            <input
                                                type='checkbox'
                                                className='k-check'
                                                aria-label={t.select(d.name, d.group)}
                                                checked={mine.includes(d.id)}
                                                onChange={(e) =>
                                                    setSelected(
                                                        e.target.checked
                                                            ? [...mine, d.id]
                                                            : mine.filter((n) => n !== d.id),
                                                    )
                                                }
                                            />
                                        </td>
                                    )}
                                    <td>
                                        <DeviceCell device={d} />
                                    </td>
                                    <td>{d.group}</td>
                                    <td>
                                        <Pools device={d} />
                                    </td>
                                    <td>
                                        <LinkState device={d} />
                                    </td>
                                    <td>
                                        <RowMenu
                                            device={d}
                                            onAction={setAction}
                                        />
                                    </td>
                                </tr>
                            ))}
                            {shown.length === 0 && (
                                <tr className='k-table__empty'>
                                    {selecting && <td />}
                                    <td colSpan={5}>
                                        {filtered ? (
                                            <span className='flex items-center gap-3'>
                                                {q ? t.noMatch(query.trim()) : t.noneShown}
                                                <Button
                                                    variant='ghost'
                                                    size='sm'
                                                    onClick={clear}
                                                >
                                                    {t.clearFilters}
                                                </Button>
                                            </span>
                                        ) : (
                                            t.noDevices
                                        )}
                                    </td>
                                </tr>
                            )}
                            {leaving.length > 0 && (
                                <tr className='k-table__sub'>
                                    {selecting && <td />}
                                    <td colSpan={5}>
                                        <LogOut className='k-icon' />
                                        {t.leaving(leaving.length)}
                                    </td>
                                </tr>
                            )}
                            {leaving.map((d) => (
                                <tr key={d.id}>
                                    {selecting && <td />}
                                    <td>
                                        <DeviceCell device={d} />
                                    </td>
                                    <td>{d.group}</td>
                                    <td>
                                        <Pools device={d} />
                                    </td>
                                    <td>
                                        <LinkState device={d} />
                                    </td>
                                    <td>
                                        <Hint content={t.keepHint}>
                                            <Button
                                                variant='ghost'
                                                size='sm'
                                                aria-label={t.keepLabel(d.name)}
                                                loading={keep.isPending && keep.variables?.id === d.id}
                                                onClick={() => keep.mutate(d)}
                                            >
                                                {t.keep}
                                            </Button>
                                        </Hint>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
            {selecting && (
                <div className='k-bulk'>
                    <div
                        className='k-bulkbar'
                        role='toolbar'
                        aria-label={t.bulk.label}
                    >
                        <span className='k-bulkbar__count'>{t.bulk.selected(mine.length)}</span>
                        <Button
                            variant='ghost'
                            size='sm'
                            disabled={!mine.length || groups.length < 2}
                            onClick={() =>
                                setAction({
                                    kind: 'move',
                                    ids: mine,
                                    from: fromGroups.length === 1 ? (fromGroups[0] ?? '') : '',
                                })
                            }
                        >
                            <ArrowRightLeft className='k-icon' />
                            {t.bulk.move}
                        </Button>
                        <Button
                            variant='ghost'
                            size='sm'
                            disabled={!mine.length || !Object.keys(pools).length}
                            onClick={() => setAction({kind: 'join', ids: mine})}
                        >
                            <Layers className='k-icon' />
                            {t.bulk.join}
                        </Button>
                        <Button
                            variant='ghost'
                            size='sm'
                            disabled={!theirPools.length}
                            onClick={() => setAction({kind: 'leave', ids: mine, pools: theirPools})}
                        >
                            {t.bulk.leave}
                        </Button>
                        <span
                            className='k-bulkbar__sep'
                            aria-hidden
                        />
                        <Button
                            variant='ghost'
                            size='sm'
                            className='k-btn--danger-text'
                            disabled={!mine.length}
                            onClick={() => setAction({kind: 'revoke', ids: mine})}
                        >
                            <Trash2 className='k-icon' />
                            {t.bulk.revoke}
                        </Button>
                        <span
                            className='k-bulkbar__sep'
                            aria-hidden
                        />
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={done}
                        >
                            {t.bulk.done}
                        </Button>
                    </div>
                </div>
            )}
            <DeviceAction
                groups={groups}
                pools={pools}
                devices={devices}
                action={action}
                onAction={setAction}
                // A bulk action done with nothing left ticked ends selecting; a row's own action leaves it be.
                onDone={(ids) =>
                    setSelected((was) => {
                        const rest = was?.filter((n) => !ids.includes(n)) ?? null
                        return rest?.length || !ids.some((n) => was?.includes(n)) ? rest : null
                    })
                }
            />
        </>
    )
}

/** Any pool, one of them, or none: a chip that opens the list, each with its devices counted. */
function PoolFilter({value, onChange}: {value: string | null; onChange: (pool: string | null) => void}) {
    const devices = useSuspenseQuery(devicesQuery).data.filter((d) => d.state !== 'revoked')
    const pools = Object.keys(useSuspenseQuery(poolsQuery).data)
    const item = (pool: string | null, label: string, count?: number) => (
        <MenuItem
            key={pool ?? 'any'}
            role='menuitemradio'
            aria-checked={value === pool}
            onSelect={() => onChange(pool)}
            hint={count}
        >
            {value === pool ? <Check className='k-icon' /> : <span className='w-4' />}
            {label}
        </MenuItem>
    )
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type='button'
                    className='k-chip'
                    aria-pressed={value !== null}
                >
                    {t.poolFilter(value === null ? t.anyPool : value || t.noPools)}
                    <ChevronDown className='k-icon k-icon--sm' />
                </button>
            </DropdownMenuTrigger>
            <MenuContent
                align='start'
                className='w-52'
            >
                <MenuLabel>{t.columns.pool}</MenuLabel>
                {item(null, t.anyPoolItem)}
                {pools.map((p) => item(p, p, devices.filter((d) => d.pools.includes(p)).length))}
                <MenuSeparator />
                {item('', t.noPools, devices.filter((d) => !d.pools.length).length)}
            </MenuContent>
        </DropdownMenu>
    )
}

function RowMenu({device: d, onAction}: {device: Device; onAction: (action: Action) => void}) {
    const dismiss = useDismissDevice()
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant='ghost'
                    size='sm'
                    icon
                    aria-label={t.actionsFor(d.name)}
                >
                    <Ellipsis className='k-icon' />
                </Button>
            </DropdownMenuTrigger>
            <MenuContent className='w-56'>
                <MenuItem
                    icon={QrCode}
                    onSelect={() => onAction({kind: 'links', device: d})}
                >
                    {t.menu.links}
                </MenuItem>
                <MenuItem
                    icon={Pencil}
                    onSelect={() => onAction({kind: 'edit', id: d.id})}
                >
                    {t.menu.edit}
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                    icon={RefreshCw}
                    onSelect={() => onAction({kind: 'renew', device: d})}
                >
                    {t.menu.renew}
                </MenuItem>
                {d.warnings.length > 0 && (
                    <MenuItem
                        icon={BellOff}
                        onSelect={() => dismiss.mutate(d.id)}
                    >
                        {t.menu.dismiss}
                    </MenuItem>
                )}
                <MenuItem
                    icon={Trash2}
                    danger
                    onSelect={() => onAction({kind: 'revoke', ids: [d.id]})}
                >
                    {t.menu.revoke}
                </MenuItem>
            </MenuContent>
        </DropdownMenu>
    )
}
