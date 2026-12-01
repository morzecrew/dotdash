import {
    Badge,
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
    Field,
    FieldHint,
    Input,
    Label,
    toast,
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Cloud, Layers, Pencil, Plus, Smartphone, Trash2, TriangleAlert, Waypoints} from 'lucide-react'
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
    const isDevice = new Set(devices.map((d) => d.id))
    return {devices, hosts, byHost, isDevice}
}

type Members = ReturnType<typeof useMembers>

/** The draft's pools, each a card of its members; each made, renamed, edited and deleted whole, in a dialog. */
export function PoolsCard() {
    const pools = useSuspenseQuery(poolsQuery).data
    const members = useMembers()
    // undefined: no editor; null: a new pool's.
    const [editing, setEditing] = useState<string | null | undefined>(undefined)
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
    return (
        <Card>
            <CardHeader>
                <CardTitle
                    role='heading'
                    aria-level={2}
                    className='flex items-center gap-2.5'
                >
                    <span className='grid size-7 place-items-center rounded-lg bg-(--mz-well) text-(--mz-text-dim)'>
                        <Layers className='size-4' />
                    </span>
                    {t.title}
                </CardTitle>
                <CardDescription className='max-w-3xl'>{t.description}</CardDescription>
                <CardAction>
                    <Button
                        variant='secondary'
                        onClick={() => setEditing(null)}
                    >
                        <Plus />
                        {t.add}
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent>
                {names.length === 0 ? (
                    <p className='text-sm text-(--mz-text-dim)'>{t.none}</p>
                ) : (
                    <div className='grid gap-3 lg:grid-cols-2'>
                        {names.map((name) => (
                            <Pool
                                key={name}
                                name={name}
                                members={pools[name] ?? []}
                                known={members}
                                onEdit={() => setEditing(name)}
                                onDelete={() => remove.mutate(name)}
                            />
                        ))}
                    </div>
                )}
            </CardContent>
            {editing !== undefined && (
                <PoolEditor
                    name={editing}
                    pools={pools}
                    known={members}
                    onClose={() => setEditing(undefined)}
                />
            )}
        </Card>
    )
}

type PoolProps = {name: string; members: string[]; known: Members; onEdit: () => void; onDelete: () => void}

function Pool({name, members, known, onEdit, onDelete}: PoolProps) {
    const devices = members.filter((m) => known.isDevice.has(m))
    const hosts = members.filter((m) => !known.isDevice.has(m))
    // The relays burnt for this pool, which its devices don't get now, listed in it or not.
    const held = [...new Set(known.hosts.filter((h) => h.held?.includes(name)).map((h) => h.of))]
    return (
        <section
            aria-label={name}
            className='flex flex-col gap-3.5 rounded-xl border border-(--mz-border) p-4'
        >
            <div className='flex items-center gap-2'>
                <h3 className='truncate font-semibold'>{name}</h3>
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
            <Row label={t.devices}>
                {devices.length ? (
                    devices.map((d) => (
                        <Badge
                            key={d}
                            variant='soft'
                        >
                            <Smartphone className='size-3' />
                            {d}
                        </Badge>
                    ))
                ) : (
                    <span className='text-sm text-(--mz-text-muted)'>{t.noDevices}</span>
                )}
            </Row>
            <Row label={t.hosts}>
                {hosts.length ? (
                    hosts.map((h) => (
                        <HostChip
                            key={h}
                            host={h}
                            known={known.byHost.get(h)}
                        />
                    ))
                ) : (
                    <span className='text-sm text-(--mz-text-muted)'>{t.noHosts}</span>
                )}
            </Row>
            {held.length > 0 && (
                <Row label={t.held}>
                    {held.map((relay) => (
                        <Tooltip key={relay}>
                            <TooltipTrigger asChild>
                                <Badge
                                    variant='soft'
                                    tone='danger'
                                    tabIndex={0}
                                >
                                    <Waypoints className='size-3' />
                                    {relay}
                                </Badge>
                            </TooltipTrigger>
                            <TooltipContent className='max-w-72'>{t.heldHint}</TooltipContent>
                        </Tooltip>
                    ))}
                </Row>
            )}
        </section>
    )
}

function Row({label, children}: {label: string; children: ReactNode}) {
    return (
        <div className='flex flex-col gap-1.5'>
            <span className='text-xs font-medium tracking-wide text-(--mz-text-dim) uppercase'>{label}</span>
            <div className='flex flex-wrap gap-1.5'>{children}</div>
        </div>
    )
}

/** A relay's or CDN's host, with what it leads to; one the manager knows nothing of, flagged. */
function HostChip({host, known}: {host: string; known?: PoolHost}) {
    const Icon = !known ? TriangleAlert : known.kind === 'relay' ? Waypoints : Cloud
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Badge
                    variant={known ? 'outline' : 'soft'}
                    tone={known ? undefined : 'warning'}
                    className='font-mono'
                    tabIndex={0}
                >
                    <Icon className='size-3' />
                    {host}
                </Badge>
            </TooltipTrigger>
            <TooltipContent className='max-w-72'>{known ? hostHint(known) : t.unknownHint}</TooltipContent>
        </Tooltip>
    )
}

const hostHint = (h: PoolHost) => (h.kind === 'relay' ? t.relayHost(h.of) : t.cdnHost(h.of))

type EditorProps = {name: string | null; pools: Pools; known: Members; onClose: () => void}

/** A pool's name and members, every member picked: the draft's devices by group, the hosts by relay or server. */
function PoolEditor({name, pools, known, onClose}: EditorProps) {
    const id = useId()
    const groups = useSuspenseQuery(groupsQuery).data
    const was = name === null ? [] : (pools[name] ?? [])
    const [title, setTitle] = useState(name ?? '')
    const [members, setMembers] = useState(was)
    const unknown = was.filter((m) => !known.isDevice.has(m) && !known.byHost.has(m))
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
