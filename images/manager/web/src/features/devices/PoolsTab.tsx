import {
    Avatar,
    AvatarFallback,
    AvatarGroup,
    Button,
    Card,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    FieldHint,
    InfoTip,
    Input,
    Label,
    toast,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Cloud, Info, Pencil, Trash2, TriangleAlert, Waypoints} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {Confirm} from '@/shared/ui/Confirm'
import {FormError} from '@/shared/ui/FormError'

import {devicesQuery, groupsQuery, poolHostsQuery, poolsQuery, savePools, type PoolHost, type Pools} from './api'
import {CheckChoice, CheckList} from './Choices'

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

/** The two letters a device goes by in a pool's stack: anna-phone is AP, phone is PH. */
const initials = (name: string) => {
    const words = name.split('-').filter(Boolean)
    return (words.length > 1 ? `${words[0]?.[0]}${words[1]?.[0]}` : name.slice(0, 2)).toUpperCase()
}

/** The draft's pools, a card each; made, renamed, edited and deleted whole, in a dialog. */
export function PoolsTab({editing, onEdit}: {editing?: string | null; onEdit: (name?: string | null) => void}) {
    const pools = useSuspenseQuery(poolsQuery).data
    const members = useMembers()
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
    const loose = members.devices.filter((d) => !pooled.has(d.id))
    const groups = new Set(members.devices.map((d) => d.group))
    return (
        <div className='flex flex-col gap-4'>
            {names.length > 0 && loose.length > 0 && (
                <p className='flex items-start gap-2 rounded-xl bg-(--mz-well) px-4 py-3 text-sm'>
                    <Info className='mt-0.5 size-4 shrink-0 text-(--mz-text-dim)' />
                    <span>
                        <span className='text-(--mz-text-dim)'>{t.noPool}</span>{' '}
                        {loose.map((d) => (groups.size > 1 ? `${d.name} (${d.group})` : d.name)).join(', ')}
                    </span>
                    <InfoTip
                        about={t.title}
                        className='ml-auto'
                    >
                        {t.why}
                    </InfoTip>
                </p>
            )}
            {names.length === 0 ? (
                <Card>
                    <p className='px-5 py-4 text-sm text-(--mz-text-dim)'>{t.none}</p>
                </Card>
            ) : (
                <div className='grid gap-4 lg:grid-cols-2 2xl:grid-cols-3'>
                    {names.map((name) => (
                        <Pool
                            key={name}
                            name={name}
                            members={pools[name] ?? []}
                            known={members}
                            onEdit={() => onEdit(name)}
                            onDelete={() => remove.mutate(name)}
                        />
                    ))}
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
        </div>
    )
}

type PoolProps = {name: string; members: string[]; known: Members; onEdit: () => void; onDelete: () => void}

function Pool({name, members, known, onEdit, onDelete}: PoolProps) {
    const devices = members.flatMap((m) => known.byId.get(m) ?? [])
    const hosts = members.filter((m) => !known.byId.has(m))
    // The relays burnt for this pool, which its devices don't get now, listed in it or not.
    const held = [...new Set(known.hosts.filter((h) => h.held?.includes(name)).map((h) => h.of))]
    return (
        <Card
            asChild
            className='flex flex-col gap-4 p-5'
        >
            <section aria-label={name}>
                <div className='flex items-center gap-2'>
                    <h2 className='truncate text-base font-semibold'>{name}</h2>
                    <div className='ml-auto flex shrink-0 items-center gap-1'>
                        <Button
                            variant='ghost'
                            size='sm'
                            aria-label={`${t.edit} ${name}`}
                            onClick={onEdit}
                        >
                            <Pencil />
                            {t.edit}
                        </Button>
                        <Confirm
                            title={t.deleteTitle(name)}
                            description={t.deleteDescription}
                            action={t.deleteAction}
                            onConfirm={onDelete}
                            trigger={
                                <Button
                                    variant='ghost'
                                    size='icon-sm'
                                    tone='danger'
                                    aria-label={`${t.delete} ${name}`}
                                    title={t.deleteAction}
                                >
                                    <Trash2 />
                                </Button>
                            }
                        />
                    </div>
                </div>
                <div className='flex items-center gap-3'>
                    {devices.length > 0 && (
                        <AvatarGroup
                            max={6}
                            size='sm'
                            aria-hidden
                        >
                            {devices.map((d) => (
                                <Avatar
                                    key={d.id}
                                    size='sm'
                                    seed={d.id}
                                    title={d.id}
                                >
                                    <AvatarFallback>{initials(d.name)}</AvatarFallback>
                                </Avatar>
                            ))}
                        </AvatarGroup>
                    )}
                    <span className='text-sm text-(--mz-text-dim)'>
                        {devices.length ? en.devices.deviceCount(devices.length) : t.noDevices}
                        <span className='sr-only'>: {devices.map((d) => d.name).join(', ')}</span>
                    </span>
                </div>
                <div className='flex flex-col gap-2 border-t border-(--mz-border) pt-3.5'>
                    <span className='text-xs font-medium text-(--mz-text-dim)'>{t.gets}</span>
                    {hosts.length === 0 && <span className='text-sm text-(--mz-text-muted)'>{t.noHosts}</span>}
                    {hosts.map((h) => (
                        <HostRow
                            key={h}
                            host={h}
                            known={known.byHost.get(h)}
                        />
                    ))}
                    {held.map((relay) => (
                        <Line
                            key={relay}
                            icon={<Waypoints className='text-(--mz-danger-text)' />}
                        >
                            <span className='text-(--mz-danger-text)'>{t.heldBack(relay)}</span>
                            <InfoTip
                                about={t.heldBack(relay)}
                                size='sm'
                            >
                                {t.heldHint}
                            </InfoTip>
                        </Line>
                    ))}
                </div>
            </section>
        </Card>
    )
}

function Line({icon, children}: {icon: ReactNode; children: ReactNode}) {
    return (
        <div className='flex min-w-0 items-center gap-2.5 text-sm [&>svg]:size-4 [&>svg]:shrink-0'>
            {icon}
            {children}
        </div>
    )
}

/** A relay's or CDN's host, with what it leads to; one the manager knows nothing of, flagged. */
function HostRow({host, known}: {host: string; known?: PoolHost}) {
    if (!known)
        return (
            <Line icon={<TriangleAlert className='text-(--mz-warning-text)' />}>
                <span className='truncate font-mono'>{host}</span>
                <span className='shrink-0 text-xs text-(--mz-warning-text)'>{t.notKnown}</span>
                <InfoTip
                    about={host}
                    size='sm'
                >
                    {t.unknownHint}
                </InfoTip>
            </Line>
        )
    const Icon = known.kind === 'relay' ? Waypoints : Cloud
    return (
        <Line icon={<Icon className='text-(--mz-text-dim)' />}>
            <span className='truncate font-mono'>{host}</span>
            <span className='shrink-0 text-xs text-(--mz-text-dim)'>
                {known.kind === 'relay' ? t.relayHost(known.of) : t.cdnHost(known.of)}
            </span>
        </Line>
    )
}

type EditorProps = {name: string | null; pools: Pools; known: Members; onClose: () => void}

/** A pool's name and members, every member picked: the draft's devices by group, the hosts by relay or server. */
function PoolEditor({name, pools, known, onClose}: EditorProps) {
    const id = useId()
    const groups = useSuspenseQuery(groupsQuery).data
    const was = name === null ? [] : (pools[name] ?? [])
    const [title, setTitle] = useState(name ?? '')
    const [members, setMembers] = useState(was)
    const unknown = was.filter((m) => !known.byId.has(m) && !known.byHost.has(m))
    const taken = title.trim() !== name && title.trim() in pools
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () => {
            const entries = Object.entries(pools).map(([p, ms]): [string, string[]] =>
                p === name ? [title.trim(), members] : [p, ms],
            )
            return savePools(Object.fromEntries(name === null ? [...entries, [title.trim(), members]] : entries))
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
    // The hosts by what they lead to, in the order the manager lists them.
    const byOf = new Map<string, PoolHost[]>()
    for (const h of known.hosts) byOf.set(h.of, [...(byOf.get(h.of) ?? []), h])
    return (
        <Dialog
            open
            onOpenChange={(open) => !open && onClose()}
        >
            <DialogContent size='xl'>
                <DialogHeader>
                    <DialogTitle>{name === null ? t.newTitle : t.editTitle(name)}</DialogTitle>
                    <DialogDescription>{t.editDescription}</DialogDescription>
                </DialogHeader>
                <form
                    className='flex flex-col gap-5'
                    onSubmit={(e) => {
                        e.preventDefault()
                        save.mutate()
                    }}
                >
                    <Field className='max-w-sm'>
                        <Label htmlFor={`${id}-name`}>{t.name}</Label>
                        <Input
                            id={`${id}-name`}
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            pattern='[a-z0-9][a-z0-9\-]{0,31}'
                            maxLength={32}
                            required
                            autoFocus={name === null}
                            aria-invalid={taken || undefined}
                        />
                        <FieldHint>{taken ? t.taken(title.trim()) : t.nameHint}</FieldHint>
                    </Field>
                    <div className='grid gap-5 md:grid-cols-2'>
                        <Column title={t.devices}>
                            {groups.map((g) => {
                                const mine = known.devices.filter((d) => d.group === g.name)
                                return (
                                    mine.length > 0 && (
                                        <Section
                                            key={g.name}
                                            title={g.name}
                                        >
                                            <CheckList label={g.name}>
                                                {mine.map((d) => (
                                                    <CheckChoice
                                                        key={d.id}
                                                        label={d.name}
                                                        hint={d.desktop ? en.devices.desktop : undefined}
                                                        {...pick(d.id)}
                                                    />
                                                ))}
                                            </CheckList>
                                        </Section>
                                    )
                                )
                            })}
                        </Column>
                        <Column title={t.hosts}>
                            {byOf.size === 0 && <p className='text-sm text-(--mz-text-dim)'>{t.noKnownHosts}</p>}
                            {[...byOf].map(([of, hosts]) => (
                                <Section
                                    key={of}
                                    title={of}
                                    hint={t.serves(hosts[0]?.groups ?? [])}
                                >
                                    <CheckList label={of}>
                                        {hosts.map((h) => (
                                            <CheckChoice
                                                key={h.host}
                                                label={<span className='font-mono'>{h.host}</span>}
                                                hint={h.kind === 'relay' ? t.relayHint : t.cdnHint}
                                                {...pick(h.host)}
                                            />
                                        ))}
                                    </CheckList>
                                </Section>
                            ))}
                            {unknown.length > 0 && (
                                <Section
                                    title={t.unknown}
                                    hint={t.unknownHint}
                                    warning
                                >
                                    <CheckList label={t.unknown}>
                                        {unknown.map((m) => (
                                            <CheckChoice
                                                key={m}
                                                label={<span className='font-mono'>{m}</span>}
                                                {...pick(m)}
                                            />
                                        ))}
                                    </CheckList>
                                </Section>
                            )}
                        </Column>
                    </div>
                    <FormError error={save.error} />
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
                            loading={save.isPending}
                            disabled={taken}
                        >
                            {en.common.save}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

function Column({title, children}: {title: string; children: ReactNode}) {
    return (
        <div className='flex min-w-0 flex-col gap-3'>
            <h3 className='text-sm font-semibold'>{title}</h3>
            {children}
        </div>
    )
}

function Section({
    title,
    hint,
    warning,
    children,
}: {
    title: string
    hint?: string
    warning?: boolean
    children: ReactNode
}) {
    return (
        <div className='flex flex-col gap-1.5'>
            <div className='flex items-baseline gap-2 text-xs'>
                <span className={`font-semibold ${warning ? 'text-(--mz-warning-text)' : 'text-(--mz-text)'}`}>
                    {title}
                </span>
                {hint && <span className='text-(--mz-text-muted)'>{hint}</span>}
            </div>
            {children}
        </div>
    )
}
