import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {getRouteApi, Link} from '@tanstack/react-router'
import {Boxes, Network, Pencil, Trash2} from 'lucide-react'
import {Fragment, useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {MachineLink} from '@/features/machines/Overview'
import {draftChanged, networkQuery} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card, RowLink, RowList} from '@/shared/ui/Card'
import {ConfirmDialog, DialogFrame} from '@/shared/ui/Dialog'
import {EmptyState} from '@/shared/ui/EmptyState'
import {KeyValueList} from '@/shared/ui/KeyValueList'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {toast} from '@/shared/ui/Toast'

import {editGroup, groupsQuery, removeGroup, type Group} from './api'
import {RadioList} from './Choices'
import {FormDialog} from './DeviceDialogs'

const t = en.devices

const route = getRouteApi('/_app/devices')

/** A group's route as its row's line, relays then servers: "r1 → a1, a2", "no relay → c1", or that none carries it. */
export const routeLine = (g: Group) =>
    g.servers.length ? `${g.relays.length ? g.relays.join(', ') : t.noRelay} → ${g.servers.join(', ')}` : t.noServerLine

/** Its own direct links where they differ from the network's, which it follows unset; undefined where they do not. */
export const ownDirect = (g: Group, networkDirect: boolean) =>
    g.servers.length > 0 && g.direct != null && g.direct !== networkDirect ? g.direct : undefined

/**
 * The server groups, a row each in one card: its route, a direct links that differs, its devices. The row opens the
 * group in a modal, by the URL (`group`), where Edit and Remove live: the tab itself only reads.
 */
export function GroupsTab() {
    const groups = useSuspenseQuery(groupsQuery).data
    const network = useSuspenseQuery(networkQuery).data
    const open = route.useSearch().group
    const navigate = route.useNavigate()
    // The network's own direct, which a group without its own follows.
    const networkDirect = network.direct !== false
    if (!groups.length)
        return (
            <Card className='mt-6'>
                <EmptyState
                    icon={Boxes}
                    title={t.noGroups}
                >
                    {t.noGroupsDescription}
                </EmptyState>
            </Card>
        )
    const shown = groups.find((g) => g.name === open)
    return (
        <>
            <Card
                className='mt-6'
                title={t.tabs.groups}
                meta={groups.length}
            >
                <RowList>
                    {groups.map((g) => {
                        const own = ownDirect(g, networkDirect)
                        return (
                            <RowLink
                                key={g.name}
                                to='/devices'
                                search={{tab: 'groups', group: g.name}}
                                icon={Network}
                                title={
                                    <>
                                        {g.name}
                                        {!g.live && <Tag tone='draft'>{t.states.added}</Tag>}
                                    </>
                                }
                                meta={
                                    <>
                                        {routeLine(g)}
                                        {own != null && <Tag tone='info'>{t.direct.tag(own)}</Tag>}
                                    </>
                                }
                                end={
                                    !g.servers.length ? (
                                        <StatusText
                                            tone='warn'
                                            icon
                                        >
                                            {t.noServerShort}
                                        </StatusText>
                                    ) : g.devices.length ? (
                                        t.deviceCount(g.devices.length)
                                    ) : (
                                        t.noDevicesShort
                                    )
                                }
                            />
                        )
                    })}
                </RowList>
            </Card>
            {shown && (
                <GroupDialog
                    key={shown.name}
                    group={shown}
                    networkDirect={networkDirect}
                    onClose={() => void navigate({search: {tab: 'groups'}})}
                />
            )}
        </>
    )
}

const directWord = (direct: boolean | null | undefined, network: boolean) =>
    direct == null ? t.direct.network(network) : direct ? t.direct.on : t.direct.off

const machines = (names: string[]) =>
    names.map((name, i) => (
        <Fragment key={name}>
            {i > 0 && ', '}
            <MachineLink name={name} />
        </Fragment>
    ))

/**
 * A group read whole: its relays and servers, its direct links and why, its devices. Edit… and Remove group… each open
 * their dialog in its place, Edit coming back to it; Remove waits until it has no devices.
 */
function GroupDialog({group: g, networkDirect, onClose}: {group: Group; networkDirect: boolean; onClose: () => void}) {
    const [asked, setAsked] = useState<'edit' | 'remove' | null>(null)
    const queryClient = useQueryClient()
    const remove = useMutation({
        mutationFn: () => removeGroup(g.name),
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: t.groupRemoved(g.name), tone: 'success'})
        },
        onError: notifyError,
    })
    if (asked === 'edit')
        return (
            <EditGroup
                group={g}
                networkDirect={networkDirect}
                onClose={() => setAsked(null)}
            />
        )
    if (asked === 'remove')
        return (
            <ConfirmDialog
                open
                onOpenChange={(open) => !open && setAsked(null)}
                title={t.removeGroupTitle(g.name)}
                description={t.removeGroupDescription}
                confirm={t.removeGroup}
                danger
                onConfirm={() => {
                    remove.mutate()
                    onClose()
                }}
            />
        )
    const on = g.direct ?? networkDirect
    const held = g.devices.length
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && onClose()}
            title={g.name}
            note={held > 0 ? t.removeFirst(held) : undefined}
            footer={
                <>
                    <Button
                        variant='danger'
                        className={held > 0 ? undefined : 'ml-auto'}
                        disabled={held > 0}
                        onClick={() => setAsked('remove')}
                    >
                        <Trash2 className='k-icon' />
                        {t.removeGroup}…
                    </Button>
                    <Button onClick={() => setAsked('edit')}>
                        <Pencil className='k-icon' />
                        {t.editGroup}
                    </Button>
                </>
            }
        >
            <KeyValueList
                items={[
                    g.relays.length > 0 && {label: t.groupFacts.relays, value: machines(g.relays)},
                    !g.relays.length &&
                        g.servers.length > 0 && {
                            label: t.groupFacts.relays,
                            value: <span className='k-muted'>{t.noRelays}</span>,
                        },
                    {
                        label: t.groupFacts.servers,
                        value: g.servers.length ? (
                            machines(g.servers)
                        ) : (
                            <span className='k-status--warn'>{t.noServer(g.name)}</span>
                        ),
                    },
                    g.servers.length > 0 && {
                        label: t.direct.label,
                        value: (
                            <>
                                <span className='flex items-center gap-2'>
                                    <span>{directWord(g.direct, networkDirect)}</span>
                                    {g.direct_changed && <Tag tone='draft'>{t.changed}</Tag>}
                                </span>
                                <span className='k-hint block'>
                                    {on ? t.direct.onHint : t.direct.offHint(g.servers)}
                                </span>
                            </>
                        ),
                    },
                    {
                        label: t.groupFacts.devices,
                        value: held ? (
                            <Link
                                to='/devices'
                                search={{group: g.name}}
                                className='k-link'
                            >
                                {t.deviceCount(held)}
                            </Link>
                        ) : (
                            <span className='k-muted'>{t.noDevicesShort}</span>
                        ),
                    },
                ]}
            />
        </DialogFrame>
    )
}

/** A group's one setting, direct links: the network's, on, or off; to the draft. */
function EditGroup({group: g, networkDirect, onClose}: {group: Group; networkDirect: boolean; onClose: () => void}) {
    const was = g.direct == null ? '' : String(g.direct)
    const [direct, setDirect] = useState(was)
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () => editGroup(g.name, direct === '' ? null : direct === 'true'),
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: t.groupSaved(g.name), tone: 'success'})
            onClose()
        },
    })
    return (
        <FormDialog
            size='sm'
            title={t.editGroupTitle(g.name)}
            description={t.direct.about}
            submit={t.saveToDraft}
            disabled={direct === was}
            pending={save.isPending}
            error={save.error}
            onSubmit={() => save.mutate()}
            onClose={onClose}
        >
            <RadioList
                label={t.direct.label}
                value={direct}
                onChange={setDirect}
                options={[
                    {value: '', label: t.direct.network(networkDirect), hint: t.direct.networkHint},
                    {value: 'true', label: t.direct.on, hint: t.direct.onHint},
                    {value: 'false', label: t.direct.off, hint: t.direct.offHint(g.servers)},
                ]}
            />
        </FormDialog>
    )
}
