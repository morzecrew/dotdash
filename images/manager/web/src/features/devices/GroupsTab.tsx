import {DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link, useNavigate} from '@tanstack/react-router'
import {Boxes, Ellipsis, Network, Pencil, RadioTower, Server, Smartphone, Trash2} from 'lucide-react'
import {Fragment, useId, useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {draftChanged, networkQuery} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card} from '@/shared/ui/Card'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {EmptyState, Quiet} from '@/shared/ui/EmptyState'
import {GroupChain} from '@/shared/ui/GroupChain'
import {MenuContent, MenuItem, MenuSeparator} from '@/shared/ui/Menu'
import {Tag} from '@/shared/ui/StatusText'
import {Tip} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'

import {editGroup, groupsQuery, removeGroup, type Group} from './api'
import {RadioList} from './Choices'
import {FormDialog} from './DeviceDialogs'

const t = en.devices

/** The server groups, a card each: the chain that serves it, its devices, and whether it gets direct links. */
export function GroupsTab() {
    const groups = useSuspenseQuery(groupsQuery).data
    const network = useSuspenseQuery(networkQuery).data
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
    return (
        <div className='k-cards k-cards--wide'>
            {groups.map((g) => (
                <GroupCard
                    key={g.name}
                    group={g}
                    // The network's own direct, which a group without its own follows.
                    networkDirect={network.direct !== false}
                />
            ))}
        </div>
    )
}

const directWord = (direct: boolean | null | undefined, network: boolean) =>
    direct == null ? t.direct.network(network) : direct ? t.direct.on : t.direct.off

function GroupCard({group: g, networkDirect}: {group: Group; networkDirect: boolean}) {
    const id = useId()
    const [asked, setAsked] = useState<'edit' | 'remove' | null>(null)
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const remove = useMutation({
        mutationFn: () => removeGroup(g.name),
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: t.groupRemoved(g.name), tone: 'success'})
        },
        onError: notifyError,
    })
    const on = g.direct ?? networkDirect
    const removeItem = (
        <MenuItem
            icon={Trash2}
            danger={!g.devices.length}
            disabled={g.devices.length > 0}
            desc={g.devices.length > 0 ? t.removeFirst(g.devices.length) : undefined}
            onSelect={() => setAsked('remove')}
        >
            {t.removeGroup}
        </MenuItem>
    )
    return (
        <section
            className='k-card'
            aria-labelledby={id}
        >
            <div className='k-card__head'>
                <h3
                    id={id}
                    className='k-section-title'
                >
                    {g.name}
                </h3>
                {!g.live && <Tag tone='draft'>{t.states.added}</Tag>}
                {g.devices.length > 0 ? (
                    <Link
                        to='/devices'
                        search={{group: g.name}}
                        className='k-link k-group-count'
                    >
                        {t.deviceCount(g.devices.length)}
                    </Link>
                ) : (
                    <span className='k-section__meta'>{t.noDevicesShort}</span>
                )}
                <div className='k-section__actions'>
                    {!g.live && !g.devices.length ? (
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={() => setAsked('remove')}
                        >
                            {t.remove}
                        </Button>
                    ) : (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant='ghost'
                                    size='sm'
                                    icon
                                    aria-label={t.moreFor(g.name)}
                                >
                                    <Ellipsis className='k-icon' />
                                </Button>
                            </DropdownMenuTrigger>
                            <MenuContent className='w-60'>
                                <MenuItem
                                    icon={Pencil}
                                    onSelect={() => setAsked('edit')}
                                >
                                    {t.editGroup}
                                </MenuItem>
                                {g.devices.length > 0 && (
                                    <MenuItem
                                        icon={Smartphone}
                                        onSelect={() => void navigate({to: '/devices', search: {group: g.name}})}
                                    >
                                        {t.showDevices}
                                    </MenuItem>
                                )}
                                <MenuSeparator />
                                {removeItem}
                            </MenuContent>
                        </DropdownMenu>
                    )}
                </div>
            </div>
            {g.servers.length ? (
                <GroupChain
                    className='k-group-chain'
                    nodes={[
                        g.relays.length
                            ? {icon: RadioTower, name: g.relays.join(', '), fig: t.relayCount(g.relays.length)}
                            : {icon: RadioTower, name: t.noRelay, fig: t.goDirect},
                        {icon: Network, name: g.name, fig: t.deviceCount(g.devices.length)},
                        {
                            icon: Server,
                            name: g.servers.map((s, i) => (
                                <Fragment key={s}>
                                    {i > 0 && ', '}
                                    <Link
                                        to='/machines/$name'
                                        params={{name: s}}
                                    >
                                        {s}
                                    </Link>
                                </Fragment>
                            )),
                            fig: t.serverCount(g.servers.length),
                        },
                    ]}
                    links={[{label: t.carry}, {label: t.reaches}]}
                />
            ) : (
                <Quiet
                    icon={Server}
                    className='k-quiet--foot'
                >
                    {t.noServer(g.name)}
                </Quiet>
            )}
            {g.servers.length > 0 && (
                <div className='k-group-direct'>
                    <div className='k-field-row__text'>
                        <span className='k-field-row__label'>
                            <Tip content={t.direct.about}>{t.direct.label}</Tip>
                            {g.direct_changed && <Tag tone='draft'>{t.changed}</Tag>}
                        </span>
                        <span className='k-hint'>{on ? t.direct.onHint : t.direct.offHint(g.servers)}</span>
                    </div>
                    <span className='k-group-direct__value'>{directWord(g.direct, networkDirect)}</span>
                </div>
            )}
            {asked === 'edit' && (
                <EditGroup
                    group={g}
                    networkDirect={networkDirect}
                    onClose={() => setAsked(null)}
                />
            )}
            <ConfirmDialog
                open={asked === 'remove'}
                onOpenChange={(open) => !open && setAsked(null)}
                title={t.removeGroupTitle(g.name)}
                description={t.removeGroupDescription}
                confirm={t.removeGroup}
                danger
                onConfirm={() => remove.mutate()}
            />
        </section>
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
