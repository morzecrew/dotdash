import {cn, DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {
    Cloud,
    Ellipsis,
    EyeOff,
    Info,
    Layers,
    Monitor,
    Pencil,
    RadioTower,
    Smartphone,
    Trash2,
    TriangleAlert,
} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {draftChanged} from '@/features/network/api'
import {useCdnName} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {EmptyState, Quiet} from '@/shared/ui/EmptyState'
import {MenuContent, MenuItem, MenuSeparator} from '@/shared/ui/Menu'
import {StatusText} from '@/shared/ui/StatusText'
import {Tip} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'

import {
    devicesQuery,
    groupsQuery,
    poolHostsQuery,
    poolsQuery,
    savePools,
    type Device,
    type PoolHost,
    type Pools,
} from './api'
import {CheckChoice, CheckList} from './Choices'
import {FormDialog} from './DeviceDialogs'

const t = en.pools

/** What the pools can name, by kind: the draft's devices, and the hosts the manager knows. */
function useMembers() {
    const devices = useSuspenseQuery(devicesQuery).data.filter((d) => d.state !== 'revoked')
    const hosts = useSuspenseQuery(poolHostsQuery).data
    const byHost = new Map(hosts.map((h) => [h.host, h]))
    // Pools name a device by its id, <name>@<group>: two groups may each have one of a name.
    const byId = new Map(devices.map((d) => [d.id, d]))
    return {devices, hosts, byHost, byId}
}

type Members = ReturnType<typeof useMembers>

/** The draft's pools, a card each, then what is in none; made, renamed, edited and deleted whole, in a dialog. */
export function PoolsTab({editing, onEdit}: {editing?: string | null; onEdit: (name?: string | null) => void}) {
    const pools = useSuspenseQuery(poolsQuery).data
    const members = useMembers()
    const [deleting, setDeleting] = useState<string | null>(null)
    const queryClient = useQueryClient()
    const remove = useMutation({
        mutationFn: (name: string) => savePools(Object.fromEntries(Object.entries(pools).filter(([p]) => p !== name))),
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: t.saved, tone: 'success'})
        },
        onError: notifyError,
    })
    const names = Object.keys(pools)
    const pooled = new Set(Object.values(pools).flat())
    return (
        <>
            {names.length === 0 ? (
                <Card className='mt-6'>
                    <EmptyState
                        icon={Layers}
                        title={t.noneTitle}
                    >
                        {t.none}
                    </EmptyState>
                </Card>
            ) : (
                <div className='k-cards'>
                    {names.map((name) => (
                        <Pool
                            key={name}
                            name={name}
                            members={pools[name] ?? []}
                            known={members}
                            onEdit={() => onEdit(name)}
                            onDelete={() => setDeleting(name)}
                        />
                    ))}
                    <InNoPool
                        devices={members.devices.filter((d) => !pooled.has(d.id))}
                        hosts={members.hosts.filter((h) => !pooled.has(h.host))}
                    />
                </div>
            )}
            {editing !== undefined && (
                <PoolEditor
                    name={editing}
                    pools={pools}
                    known={members}
                    onClose={() => onEdit(undefined)}
                />
            )}
            <ConfirmDialog
                open={deleting !== null}
                onOpenChange={(open) => !open && setDeleting(null)}
                title={t.deleteTitle(deleting ?? '')}
                description={t.deleteDescription}
                confirm={t.deleteAction}
                danger
                onConfirm={() => deleting && remove.mutate(deleting)}
            />
        </>
    )
}

function Head({id, title, meta, actions}: {id: string; title: string; meta: ReactNode; actions?: ReactNode}) {
    return (
        <div className='k-card__head'>
            <h3
                id={id}
                className='k-section-title'
            >
                {title}
            </h3>
            <span className='k-section__meta'>{meta}</span>
            {actions && <div className='k-section__actions'>{actions}</div>}
        </div>
    )
}

/** Its devices as named chips, with their group: two groups may share a name. */
function MemberChips({devices}: {devices: Device[]}) {
    if (!devices.length) return <span className='k-muted'>{t.noDevices}</span>
    return (
        <div className='k-members'>
            {devices.map((d) => {
                const Icon = d.desktop ? Monitor : Smartphone
                return (
                    <span
                        key={d.id}
                        className='k-member'
                    >
                        <Icon className='k-icon' />
                        {d.name} <span className='k-member__group'>{d.group}</span>
                    </span>
                )
            })}
        </div>
    )
}

type PoolProps = {name: string; members: string[]; known: Members; onEdit: () => void; onDelete: () => void}

function Pool({name, members, known, onEdit, onDelete}: PoolProps) {
    const id = useId()
    const devices = members.flatMap((m) => known.byId.get(m) ?? [])
    const hosts = members.filter((m) => !known.byId.has(m))
    // The relays held back from this pool, which its devices don't get now, listed in it or not.
    const held = [...new Set(known.hosts.filter((h) => h.held?.includes(name)).map((h) => h.of))]
    return (
        <section
            className='k-card'
            aria-labelledby={id}
        >
            <Head
                id={id}
                title={name}
                meta={t.summary(devices.length, hosts.length)}
                actions={
                    <>
                        <Button
                            variant='ghost'
                            size='sm'
                            aria-label={t.editLabel(name)}
                            onClick={onEdit}
                        >
                            <Pencil className='k-icon k-icon--sm' />
                            {t.edit}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant='ghost'
                                    size='sm'
                                    icon
                                    aria-label={t.moreFor(name)}
                                >
                                    <Ellipsis className='k-icon' />
                                </Button>
                            </DropdownMenuTrigger>
                            <MenuContent className='w-52'>
                                <MenuItem
                                    icon={Pencil}
                                    onSelect={onEdit}
                                >
                                    {t.edit}
                                </MenuItem>
                                <MenuSeparator />
                                <MenuItem
                                    icon={Trash2}
                                    danger
                                    onSelect={onDelete}
                                >
                                    {t.delete}
                                </MenuItem>
                            </MenuContent>
                        </DropdownMenu>
                    </>
                }
            />
            <span className='k-card__label'>{t.devices}</span>
            <MemberChips devices={devices} />
            <span className='k-card__label'>{t.gets}</span>
            {hosts.length === 0 && !held.length ? (
                <span className='k-muted'>{t.noHosts}</span>
            ) : (
                <div className='k-rows'>
                    {hosts.map((h) => (
                        <HostRow
                            key={h}
                            host={h}
                            known={known.byHost.get(h)}
                        />
                    ))}
                    {held.map((relay) => (
                        <div
                            key={relay}
                            className='k-row'
                        >
                            <span className='k-row__lead k-row__lead--warn'>
                                <EyeOff className='k-icon' />
                            </span>
                            <span className='k-row__main'>
                                <span className='k-row__title'>
                                    <StatusText tone='warn'>{t.heldBack(relay)}</StatusText>
                                </span>
                                <span className='k-row__meta'>{t.heldHint(name)}</span>
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </section>
    )
}

/** A relay's host, or a CDN's hosts, with what it leads to; one the manager knows nothing of, flagged. */
function HostRow({host, known}: {host: string; known?: PoolHost}) {
    const cdn = useCdnName()
    const hosts = known?.hosts?.length ? known.hosts : [host]
    const Icon = !known ? TriangleAlert : known.kind === 'relay' ? RadioTower : Cloud
    return (
        <div className='k-row'>
            <span className={cn('k-row__lead', !known && 'k-row__lead--warn')}>
                <Icon className='k-icon' />
            </span>
            <span className='k-row__main'>
                {known?.kind === 'cdn' ? (
                    <Tip content={hosts.join(', ')}>{known.name ?? cdn(hosts[0] ?? host)}</Tip>
                ) : (
                    <Code value={hosts.join(', ')} />
                )}
            </span>
            <span className='k-row__end k-pool-of'>
                {!known ? (
                    <Tip content={t.unknownHint}>
                        <StatusText tone='warn'>{t.notKnown}</StatusText>
                    </Tip>
                ) : known.kind === 'relay' ? (
                    t.relayHost(known.of)
                ) : (
                    t.cdnHost(known.of)
                )}
            </span>
        </div>
    )
}

/** Not a pool to edit: the devices in none, and the hosts in none, which every device gets. */
function InNoPool({devices, hosts}: {devices: Device[]; hosts: PoolHost[]}) {
    const id = useId()
    return (
        <section
            className='k-card k-card--quiet'
            aria-labelledby={id}
        >
            <Head
                id={id}
                title={t.inNone}
                meta={t.inNoneMeta}
            />
            <span className='k-card__label'>{t.devices}</span>
            <MemberChips devices={devices} />
            <span className='k-card__label'>{t.getsWithEvery}</span>
            {hosts.length ? (
                <div className='k-rows'>
                    {hosts.map((h) => (
                        <HostRow
                            key={h.host}
                            host={h.host}
                            known={h}
                        />
                    ))}
                </div>
            ) : (
                <span className='k-muted'>{t.noHostsInNone}</span>
            )}
            <Quiet
                icon={Info}
                className='k-quiet--foot'
            >
                {t.why}
            </Quiet>
        </section>
    )
}

type EditorProps = {name: string | null; pools: Pools; known: Members; onClose: () => void}

/** A pool's name and members, every member picked: the draft's devices by group, the hosts by relay or server. */
function PoolEditor({name, pools, known, onClose}: EditorProps) {
    const id = useId()
    const cdn = useCdnName()
    const groups = useSuspenseQuery(groupsQuery).data
    const was = name === null ? [] : (pools[name] ?? [])
    const [title, setTitle] = useState(name ?? '')
    const [members, setMembers] = useState(was)
    const unknown = was.filter((m) => !known.byId.has(m) && !known.byHost.has(m))
    const wanted = title.trim()
    const taken = wanted !== name && wanted in pools
    const shaped = /^[a-z0-9][a-z0-9-]{0,31}$/.test(wanted)
    const changed = wanted !== name || members.length !== was.length || members.some((m) => !was.includes(m))
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () => {
            const entries = Object.entries(pools).map(([p, ms]): [string, string[]] =>
                p === name ? [wanted, members] : [p, ms],
            )
            return savePools(Object.fromEntries(name === null ? [...entries, [wanted, members]] : entries))
        },
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: t.saved, tone: 'success'})
            onClose()
        },
    })
    const pick = (m: string) => ({
        checked: members.includes(m),
        onChange: (on: boolean) => setMembers(on ? [...members, m] : members.filter((x) => x !== m)),
    })
    // The pools a member is in besides this one: "in work", or "in no pool now".
    const elsewhere = (m: string) => {
        const in_ = Object.entries(pools)
            .filter(([p, ms]) => p !== name && ms.includes(m))
            .map(([p]) => p)
        return in_.length ? t.inPools(in_) : null
    }
    // The hosts by what they lead to, in the order the manager lists them.
    const byOf = new Map<string, PoolHost[]>()
    for (const h of known.hosts) byOf.set(h.of, [...(byOf.get(h.of) ?? []), h])
    return (
        <FormDialog
            size='lg'
            title={name === null ? t.newTitle : t.editTitle(name)}
            description={t.editDescription}
            note={en.devices.toDraft}
            submit={en.devices.saveToDraft}
            disabled={!changed || taken || !shaped}
            pending={save.isPending}
            error={save.error}
            onSubmit={() => save.mutate()}
            onClose={onClose}
        >
            <div className={cn('k-field max-w-70', (taken || (!!wanted && !shaped)) && 'is-invalid')}>
                <label
                    className='k-label'
                    htmlFor={id}
                >
                    {t.name}
                </label>
                <input
                    id={id}
                    className='k-input'
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={32}
                    autoComplete='off'
                    autoFocus={name === null}
                    aria-invalid={taken || undefined}
                    aria-describedby={`${id}-hint`}
                />
                <span
                    id={`${id}-hint`}
                    className='k-hint'
                    role={taken ? 'alert' : undefined}
                >
                    {taken ? t.taken(wanted) : t.nameHint}
                </span>
            </div>
            <div className='k-pool-cols'>
                <div className='k-pool-col'>
                    <h4>{t.devices}</h4>
                    {groups.map((g) => {
                        const mine = known.devices.filter((d) => d.group === g.name)
                        return (
                            mine.length > 0 && (
                                <div
                                    key={g.name}
                                    className='k-choice-group'
                                >
                                    <span className='k-choice-group__head'>{g.name}</span>
                                    <CheckList label={g.name}>
                                        {mine.map((d) => (
                                            <CheckChoice
                                                key={d.id}
                                                label={d.name}
                                                hint={
                                                    [d.desktop && en.devices.desktop, elsewhere(d.id)]
                                                        .filter(Boolean)
                                                        .join(' · ') || undefined
                                                }
                                                {...pick(d.id)}
                                            />
                                        ))}
                                    </CheckList>
                                </div>
                            )
                        )
                    })}
                </div>
                <div className='k-pool-col'>
                    <h4>{t.hosts}</h4>
                    {byOf.size === 0 && <p className='k-hint'>{t.noKnownHosts}</p>}
                    {[...byOf].map(([of, hosts]) => (
                        <div
                            key={of}
                            className='k-choice-group'
                        >
                            <span className='k-choice-group__head'>
                                {of} <span>{t.serves(hosts[0]?.groups ?? [])}</span>
                            </span>
                            <CheckList label={of}>
                                {hosts.map((h) => (
                                    <CheckChoice
                                        key={h.host}
                                        label={
                                            h.kind === 'cdn' ? (
                                                (h.name ?? cdn(h.hosts?.[0] ?? h.host))
                                            ) : (
                                                <span className='k-mono'>{h.host}</span>
                                            )
                                        }
                                        hint={[
                                            h.kind === 'relay'
                                                ? t.relayHint
                                                : t.cdnHint((h.hosts ?? [h.host]).join(', ')),
                                            elsewhere(h.host) ?? (!was.includes(h.host) && t.inNoPoolNow),
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                        {...pick(h.host)}
                                    />
                                ))}
                            </CheckList>
                        </div>
                    ))}
                    {unknown.length > 0 && (
                        <div className='k-choice-group'>
                            <span className='k-choice-group__head k-choice-group__head--warn'>
                                {t.unknown} <span>{t.unknownHint}</span>
                            </span>
                            <CheckList label={t.unknown}>
                                {unknown.map((m) => (
                                    <CheckChoice
                                        key={m}
                                        label={<span className='k-mono'>{m}</span>}
                                        {...pick(m)}
                                    />
                                ))}
                            </CheckList>
                        </div>
                    )}
                </div>
            </div>
        </FormDialog>
    )
}
