import {Badge, Card, Empty, EmptyDescription, EmptyMedia, EmptyTitle, InfoTip} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {Boxes} from 'lucide-react'
import {Fragment} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {Confirm} from '@/shared/ui/Confirm'
import {KeyValue, KeyValueList} from '@/shared/ui/KeyValue'

import {editGroup, groupsQuery, removeGroup, type Group} from './api'

const t = en.devices

/** The server groups, a card each: what serves them, whether they get direct links, and how many devices they hold. */
export function GroupsTab() {
    const groups = useSuspenseQuery(groupsQuery).data
    if (!groups.length)
        return (
            <Card>
                <Empty>
                    <EmptyMedia>
                        <Boxes />
                    </EmptyMedia>
                    <EmptyTitle>{t.noGroups}</EmptyTitle>
                    <EmptyDescription>{t.noGroupsDescription}</EmptyDescription>
                </Empty>
            </Card>
        )
    return (
        <div className='grid gap-4 lg:grid-cols-2 2xl:grid-cols-3'>
            {groups.map((g) => (
                <GroupCard
                    key={g.name}
                    group={g}
                />
            ))}
        </div>
    )
}

function GroupCard({group}: {group: Group}) {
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
    return (
        <Card asChild>
            <section
                aria-label={group.name}
                className='flex flex-col gap-4 p-5'
            >
                <div className='flex items-center gap-2'>
                    <h2 className='truncate text-base font-semibold'>{group.name}</h2>
                    {!group.live && <Badge variant='outline'>{t.inDraft}</Badge>}
                    <span className='ml-auto text-sm text-(--mz-text-dim)'>{t.deviceCount(group.devices.length)}</span>
                </div>
                <KeyValueList>
                    <KeyValue label={t.servers}>
                        <Machines names={group.servers} />
                    </KeyValue>
                    <KeyValue label={t.relays}>
                        <Machines names={group.relays} />
                    </KeyValue>
                    <KeyValue
                        label={
                            <span className='inline-flex items-center gap-1'>
                                {t.groupDirect}
                                <InfoTip
                                    about={t.groupDirect}
                                    size='sm'
                                >
                                    {t.groupDirectHint}
                                </InfoTip>
                            </span>
                        }
                    >
                        <select
                            className='mz-input h-7 w-auto py-0 text-sm'
                            aria-label={`${t.groupDirect}: ${group.name}`}
                            value={group.direct == null ? '' : String(group.direct)}
                            disabled={direct.isPending}
                            onChange={(e) => direct.mutate(e.target.value === '' ? null : e.target.value === 'true')}
                        >
                            <option value=''>{t.groupDirectNetwork}</option>
                            <option value='true'>{t.groupDirectOn}</option>
                            <option value='false'>{t.groupDirectOff}</option>
                        </select>
                    </KeyValue>
                </KeyValueList>
                {group.devices.length === 0 && (
                    <div className='-mb-1 border-t border-(--mz-border) pt-3'>
                        <Confirm
                            title={t.removeGroupTitle(group.name)}
                            description={t.removeGroupDescription}
                            action={t.removeGroup}
                            onConfirm={() => remove.mutate()}
                        />
                    </div>
                )}
            </section>
        </Card>
    )
}

function Machines({names}: {names: string[]}) {
    if (!names.length) return <span className='text-(--mz-text-muted)'>{t.noneYet}</span>
    return names.map((n, i) => (
        <Fragment key={n}>
            {i > 0 && ', '}
            <Link
                to='/machines/$name'
                params={{name: n}}
                className='font-mono text-(--mz-primary-text) hover:underline'
            >
                {n}
            </Link>
        </Fragment>
    ))
}
