import {Button, Card, CardContent, CardHeader, CardTitle, PageHeader, Stat, StatGroup} from '@morze/ui'
import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {FilePenLine} from 'lucide-react'

import {applyQuery, deploymentsQuery} from '@/features/apply/api'
import {checksQuery} from '@/features/checks/api'
import {devicesQuery, groupsQuery, type Group} from '@/features/devices/api'
import {published} from '@/features/firstrun/api'
import {SetupChecklist} from '@/features/firstrun/GettingStarted'
import {machinesQuery, type Machine} from '@/features/machines/api'
import {healthWord, verdict} from '@/features/machines/health'
import {networkQuery} from '@/features/network/api'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {KeyValue, KeyValueList} from '@/shared/ui/KeyValue'
import {Dot, StatusText} from '@/shared/ui/status'

import {attention, fleet, lastPublish, percent, pickedUp, releases, staged} from './overview'

const t = en.overview
const LINK = 'text-sm text-(--mz-primary-text) hover:underline'

/** The landing page: the network now, what needs you, and until the first Publish, the setup checklist above it. */
export function OverviewPage() {
    const machines = useSuspenseQuery(machinesQuery).data
    const groups = useSuspenseQuery(groupsQuery).data
    const devices = useSuspenseQuery(devicesQuery).data
    const deployments = useQuery(deploymentsQuery).data ?? []
    const preview = useQuery(applyQuery).data
    const live = published(machines)
    const serverGroups = groups.filter((g) => g.servers.length > 0)
    const last = lastPublish(deployments)
    const drafted =
        !!preview && (preview.edited || preview.machines.some((m) => m.state === 'first' || m.state === 'changed'))
    const facts = [
        live && last?.revision != null ? t.published(last.revision, ago(last.at)) : live ? null : t.settingUp,
        machines.length ? t.machines(machines.length) : null,
        serverGroups.length ? t.groups(serverGroups.length) : null,
    ]
    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
                description={facts.filter(Boolean).join(' · ')}
                actions={
                    live &&
                    drafted && (
                        <span className='flex items-center gap-3'>
                            <StatusText
                                tone='warn'
                                className='text-sm'
                            >
                                {t.drafted}
                            </StatusText>
                            <Button asChild>
                                <Link to='/apply'>
                                    <FilePenLine />
                                    {t.review}
                                </Link>
                            </Button>
                        </span>
                    )
                }
            />
            {!live && <SetupChecklist />}
            <Glance
                machines={machines}
                groups={groups}
                devices={devices.length}
            />
            <div className='grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'>
                <Attention machines={machines} />
                <Updates machines={machines} />
            </div>
            {serverGroups.length > 0 && (
                <div className='grid gap-4 md:grid-cols-2'>
                    {serverGroups.map((g) => (
                        <GroupCard
                            key={g.name}
                            group={g}
                            machines={machines}
                        />
                    ))}
                </div>
            )}
            <Activity />
        </div>
    )
}

function Glance({machines, groups, devices}: {machines: Machine[]; groups: Group[]; devices: number}) {
    const checks = useQuery(checksQuery)
    const n = fleet(machines, checks.data ?? [])
    const through = percent(n.through, n.paths)
    const ratio = (part: number, whole: number) => (whole ? `${part}/${whole}` : en.common.none)
    return (
        <section
            aria-label={t.glance}
            className='flex flex-col gap-3'
        >
            <h2 className='text-sm font-medium text-(--mz-text-dim)'>{t.glance}</h2>
            <StatGroup minItemWidth={170}>
                <Stat
                    label={t.healthy}
                    info={t.healthyInfo}
                    value={ratio(n.healthy, n.joined)}
                    tone={n.bad ? 'danger' : n.healthy < n.joined ? 'warning' : undefined}
                    hint={
                        n.bad
                            ? t.bad(n.bad)
                            : n.machines > n.joined
                              ? t.notJoined(n.machines - n.joined)
                              : n.joined
                                ? t.allFine
                                : undefined
                    }
                />
                <Stat
                    label={t.relays}
                    value={ratio(n.relaysLive, n.relays)}
                    tone={n.relaysBurnt ? 'danger' : undefined}
                    hint={n.relays ? (n.relaysBurnt ? t.burnt(n.relaysBurnt) : t.noneBurnt) : undefined}
                />
                <Stat
                    label={t.paths}
                    info={t.pathsInfo}
                    value={through === null ? en.common.none : `${through} %`}
                    tone={through !== null && through < 100 ? 'warning' : undefined}
                    hint={n.paths ? t.pathsOf(n.through, n.paths) : t.noPaths}
                />
                <Stat
                    label={t.devices}
                    value={devices}
                    hint={t.devicesIn(groups.filter((g) => g.devices.length > 0).length)}
                />
                <Stat
                    label={t.checks}
                    loading={checks.isPending}
                    value={n.failing ? t.failing(n.failing) : t.passing}
                    tone={n.failing ? 'danger' : undefined}
                    hint={n.warnings ? t.warnings(n.warnings) : undefined}
                />
            </StatGroup>
        </section>
    )
}

function Attention({machines}: {machines: Machine[]}) {
    const items = attention(machines, useQuery(checksQuery).data ?? [])
    return (
        <Card>
            <CardHeader>
                <CardTitle>{t.attention}</CardTitle>
            </CardHeader>
            <CardContent className='pt-0'>
                {items.length === 0 ? (
                    <StatusText
                        tone='ok'
                        className='text-sm text-(--mz-text-dim)'
                    >
                        {t.calm}
                    </StatusText>
                ) : (
                    <ul className='flex flex-col'>
                        {items.map((item) => (
                            <li
                                key={item.key}
                                className='flex items-center gap-3 py-2 not-last:border-b not-last:border-(--mz-border)'
                            >
                                <Dot tone={item.tone} />
                                <span className='flex min-w-0 flex-1 flex-col'>
                                    <span className='truncate text-sm font-medium'>{item.title}</span>
                                    {item.detail && (
                                        <span className='truncate text-xs text-(--mz-text-dim)'>{item.detail}</span>
                                    )}
                                </span>
                                {item.machine ? (
                                    <Link
                                        to='/machines/$name'
                                        params={{name: item.machine}}
                                        className={LINK}
                                    >
                                        {t.open(item.machine)}
                                    </Link>
                                ) : (
                                    <Link
                                        to='/checks'
                                        className={LINK}
                                    >
                                        {t.openChecks}
                                    </Link>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </CardContent>
        </Card>
    )
}

const KINDS = ['server', 'relay', 'canary'] as const

function Updates({machines}: {machines: Machine[]}) {
    const network = useSuspenseQuery(networkQuery).data
    const waiting = staged(machines)[0]
    const running = releases(machines)
    const n = en.network
    const policy = (release: string | null | undefined) =>
        !release ? n.kindReleaseTimer : release === 'hold' ? n.kindReleaseHold : n.kindReleaseVersion(release)
    return (
        <Card>
            <CardHeader>
                <CardTitle>{t.updates}</CardTitle>
            </CardHeader>
            <CardContent className='flex flex-col gap-4 pt-0'>
                <div className='flex flex-col gap-1 text-sm'>
                    <span className='font-medium'>{waiting ? t.staged(waiting[0], waiting[1]) : t.current}</span>
                    {network.hold_updates && (
                        <StatusText
                            tone='warn'
                            className='text-xs'
                        >
                            {t.holding}
                        </StatusText>
                    )}
                </div>
                <KeyValueList>
                    {running.length > 0 && (
                        <KeyValue label={t.byRelease}>
                            {running.map(([v, count]) => n.onVersion(count, v)).join(' · ')}
                        </KeyValue>
                    )}
                    {KINDS.map((kind) => (
                        <KeyValue
                            key={kind}
                            label={t[kind]}
                        >
                            {policy(network[`${kind}_release`])}
                        </KeyValue>
                    ))}
                </KeyValueList>
                <Link
                    to='/settings/updates'
                    className={LINK}
                >
                    {t.releaseSettings}
                </Link>
            </CardContent>
        </Card>
    )
}

/** Its machines as dots that link to them, the state in each link's name. */
function MachineDots({names, machines}: {names: string[]; machines: Machine[]}) {
    if (!names.length) return en.common.none
    return (
        <span className='flex flex-wrap gap-x-4 gap-y-1'>
            {names.map((name) => {
                const m = machines.find((x) => x.name === name)
                return (
                    <Link
                        key={name}
                        to='/machines/$name'
                        params={{name}}
                        className='inline-flex items-center gap-1.5 hover:underline'
                        aria-label={m ? `${name}: ${healthWord(m).text}` : name}
                    >
                        <Dot tone={m ? verdict(m) : 'idle'} />
                        {name}
                    </Link>
                )
            })}
        </span>
    )
}

function GroupCard({group, machines}: {group: Group; machines: Machine[]}) {
    const mine = machines.filter((m) => group.servers.includes(m.name) || group.relays.includes(m.name))
    const paths = mine.flatMap((m) => Object.values(m.paths ?? {}))
    const through = percent(paths.filter((p) => p === 'ok').length, paths.length)
    return (
        <Card>
            <CardHeader>
                <CardTitle className='flex items-baseline gap-2'>
                    <span className='font-mono'>{group.name}</span>
                    <span className='text-xs font-normal text-(--mz-text-dim)'>{t.group}</span>
                </CardTitle>
            </CardHeader>
            <CardContent className='flex flex-col gap-3 pt-0'>
                <span className='flex flex-wrap gap-x-4 text-sm'>
                    <StatusText tone={group.live ? 'ok' : 'idle'}>{group.live ? t.live : t.notLive}</StatusText>
                    {through !== null && <span>{t.through(through)}</span>}
                    <span className='text-(--mz-text-dim)'>{t.groupDevices(group.devices.length)}</span>
                </span>
                <KeyValueList>
                    <KeyValue label={t.servers}>
                        <MachineDots
                            names={group.servers}
                            machines={machines}
                        />
                    </KeyValue>
                    <KeyValue label={t.groupRelays}>
                        <MachineDots
                            names={group.relays}
                            machines={machines}
                        />
                    </KeyValue>
                </KeyValueList>
            </CardContent>
        </Card>
    )
}

function Activity() {
    const deployments = useQuery(deploymentsQuery).data ?? []
    return (
        <Card>
            <CardHeader>
                <CardTitle>{t.activity}</CardTitle>
            </CardHeader>
            <CardContent className='flex flex-col gap-3 pt-0'>
                {deployments.length === 0 ? (
                    <span className='text-sm text-(--mz-text-dim)'>{t.noActivity}</span>
                ) : (
                    <ul className='flex flex-col'>
                        {deployments.slice(0, 5).map((d) => {
                            const {applied, of} = pickedUp(d)
                            return (
                                <li
                                    key={`${d.at}-${d.cause}`}
                                    className='flex flex-wrap items-baseline gap-x-3 py-2 text-sm not-last:border-b not-last:border-(--mz-border)'
                                >
                                    <span className='w-28 shrink-0 text-xs text-(--mz-text-dim)'>{ago(d.at)}</span>
                                    <span className='flex-1'>
                                        {t.deployed(en.deployments.causes[d.cause], d.revision)}
                                    </span>
                                    <span className='text-xs text-(--mz-text-dim)'>{t.appliedOf(applied, of)}</span>
                                </li>
                            )
                        })}
                    </ul>
                )}
                <Link
                    to='/apply'
                    className={LINK}
                >
                    {t.allDeployments}
                </Link>
            </CardContent>
        </Card>
    )
}
