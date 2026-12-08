import {cn} from '@morze/ui'
import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    Archive,
    ArrowRight,
    Check,
    CircleArrowUp,
    CircleCheck,
    CircleX,
    Clock,
    Info,
    Layers,
    Pencil,
    RefreshCw,
    RotateCcw,
    ShieldCheck,
    TriangleAlert,
    Upload,
    type LucideIcon,
} from 'lucide-react'
import {useState} from 'react'

import {deploymentsQuery} from '@/features/apply/api'
import {useRollout, WavesRow} from '@/features/apply/Waves'
import {backupsQuery} from '@/features/backups/api'
import {age} from '@/features/backups/BackupsSettings'
import {checksQuery} from '@/features/checks/api'
import {devicesQuery, groupsQuery} from '@/features/devices/api'
import {published} from '@/features/firstrun/api'
import {SetupChecklist} from '@/features/firstrun/GettingStarted'
import {machinesQuery, shownName, type Machine} from '@/features/machines/api'
import {CERT_WARN} from '@/features/machines/health'
import {bytes} from '@/features/machines/MetricDetail'
import {networkQuery} from '@/features/network/api'
import {UpdateDialog} from '@/features/network/UpdateDialog'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {useSlow} from '@/shared/slow'
import {ActivityRow} from '@/shared/ui/ActivityRow'
import {buttonClass} from '@/shared/ui/Button'
import {Card, CardBody, RowList, SectionHeader} from '@/shared/ui/Card'
import {Quiet} from '@/shared/ui/EmptyState'
import {HealthLine} from '@/shared/ui/HealthLine'
import {IssueRow} from '@/shared/ui/IssueRow'
import {KpiTile, KpiTileLink} from '@/shared/ui/KpiTile'
import {Sparkline} from '@/shared/ui/Sparkline'
import {StatusText} from '@/shared/ui/StatusText'

import {activityQuery, fleetHistoryQuery, type Activity, type FleetSpan} from './api'
import {GroupChain} from './GroupChain'
import {
    attention,
    byRelease,
    devicePaths,
    fleet,
    held,
    indirect,
    KIND_ICON,
    lastPublish,
    outRelease,
    overSlow,
    SCHEDULE,
} from './overview'
import {VersionBar} from './VersionBar'

const t = en.overview

/** The landing page: one health line, what needs you, the trends, the groups, activity and updates. */
export function OverviewPage() {
    const machines = useSuspenseQuery(machinesQuery).data
    if (!published(machines)) return <FirstRun />
    return <Dashboard machines={machines} />
}

/** Until the first Publish the page is the setup checklist, under a health line that counts its steps. */
function FirstRun() {
    return (
        <div className='fr-page'>
            <SetupChecklist />
            <p className='st-pointer mt-3'>
                <Info className='k-icon' />
                <span>{t.stepsStay}</span>
            </p>
        </div>
    )
}

/** The servers devices don't reach themselves, by their groups' direct and the network's. */
function useIndirect() {
    const groups = useQuery(groupsQuery).data ?? []
    return indirect(groups, useQuery(networkQuery).data?.direct !== false)
}

function Dashboard({machines}: {machines: Machine[]}) {
    const checks = useQuery(checksQuery).data ?? []
    const n = fleet(machines, checks, useIndirect())
    const items = attention(machines, checks)
    const activity = useQuery(activityQuery).data ?? []
    const published = lastPublish(useQuery(deploymentsQuery).data ?? [])
    const read = Math.max(0, ...machines.map((m) => m.seen_at ?? 0))
    const parts = [
        n.paths > 0 && (n.through === n.paths ? t.pathsThrough(n.paths) : t.pathsOf(n.through, n.paths)),
        n.joined > 0 && (n.healthy === n.joined ? t.onTime(n.joined) : t.healthyOf(n.healthy, n.joined)),
        !items.length && published?.revision != null && t.publishedAgo(published.revision, ago(published.at)),
        read > 0 && t.read(ago(read)),
    ]
    const bad = items.some((i) => i.tone === 'bad')
    return (
        <>
            {items.length ? (
                <HealthLine
                    icon={bad ? CircleX : TriangleAlert}
                    tone={bad ? 'bad' : 'warn'}
                    title={t.needYou(items.length)}
                    parts={parts}
                    actions={
                        <Link
                            to='/checks'
                            className={buttonClass()}
                        >
                            {t.openChecks}
                        </Link>
                    }
                />
            ) : (
                <HealthLine
                    icon={Check}
                    title={t.quiet}
                    parts={parts}
                />
            )}
            {items.length > 0 && (
                <section
                    className='k-card ov-attention'
                    aria-label={t.attention}
                >
                    <ul className='k-rows'>
                        {items.map((item) => (
                            <IssueRow
                                key={item.key}
                                tone={item.tone}
                                toneLabel={en.checks.tones[item.tone === 'bad' ? 'fail' : 'warning'] ?? ''}
                                title={item.machine ? `${item.title}: ${item.detail ?? ''}` : item.title}
                                evidence={item.machine ? undefined : item.detail}
                                links={
                                    item.machines?.length
                                        ? item.machines.map((name) => (
                                              <MachineLink
                                                  key={name}
                                                  name={name}
                                                  machines={machines}
                                              />
                                          ))
                                        : undefined
                                }
                                actions={
                                    item.machine ? (
                                        <Link
                                            to='/machines/$name'
                                            params={{name: item.machine}}
                                            className={buttonClass({variant: 'ghost', size: 'sm'})}
                                        >
                                            {t.open(item.title)}
                                            <ArrowRight className='k-icon k-icon--sm' />
                                        </Link>
                                    ) : (
                                        <Link
                                            to='/checks'
                                            className={buttonClass({variant: 'ghost', size: 'sm'})}
                                        >
                                            {t.openCheck}
                                            <ArrowRight className='k-icon k-icon--sm' />
                                        </Link>
                                    )
                                }
                            />
                        ))}
                    </ul>
                </section>
            )}
            <Kpis
                machines={machines}
                items={items}
            />
            <Groups machines={machines} />
            <div className='ov-split'>
                <ActivityCard activity={activity} />
                <UpdatesCard machines={machines} />
            </div>
        </>
    )
}

function MachineLink({name, machines}: {name: string; machines: Machine[]}) {
    const m = machines.find((x) => x.name === name)
    const Icon = KIND_ICON[m?.kind ?? ''] ?? KIND_ICON.server
    return (
        <Link
            to='/machines/$name'
            params={{name}}
            className='k-mlink'
        >
            {Icon && <Icon className='k-icon' />}
            {m ? shownName(m) : name}
        </Link>
    )
}

const signed = (v: number, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(digits)}`

/** Under three points a trend says it is collecting, rather than drawing a lone dot. */
const TREND_FROM = 3

function Kpis({machines, items}: {machines: Machine[]; items: ReturnType<typeof attention>}) {
    const [span, setSpan] = useState<FleetSpan>('day')
    const history = useQuery(fleetHistoryQuery(span))
    const backups = useQuery(backupsQuery).data
    const groups = useSuspenseQuery(groupsQuery).data
    const devices = useSuspenseQuery(devicesQuery).data
    const checks = useQuery(checksQuery).data ?? []
    const over = overSlow(machines, useSlow())
    const n = fleet(machines, checks, useIndirect())
    const h = history.data
    const canaries = machines.filter((m) => m.kind === 'canary').map((m) => m.name)

    const success = (h?.success ?? []).map((p) => Math.round(p.mean * 1000) / 10)
    const latency = (h?.latency ?? []).map((p) => Math.round(p.p50))
    const nowSuccess = h?.now.success
    const beforeSuccess = h?.before.success
    const nowMs = h?.now.latency_ms
    const beforeMs = h?.before.latency_ms
    // Traffic by step along the span, a step with no count empty: bars keep their place in time.
    const steps = h ? Math.round(h.span / h.step) : 0
    const moved: (number | null)[] = Array.from({length: steps}, () => null)
    for (const p of h?.traffic ?? []) {
        const i = h ? Math.floor((p.at - h.start) / h.step) : -1
        if (i >= 0 && i < steps) moved[i] = p.mean * p.n
    }
    const nowBytes = h?.now.bytes
    const beforeBytes = h?.before.bytes
    const [movedValue, movedUnit, movedScale] = nowBytes != null ? bytes(nowBytes) : [null, '', 1]
    const failing = checks.find((c) => c.state === 'fail')
    // A failing check makes a dip red; a dip alone, amber.
    const successTone =
        nowSuccess != null && nowSuccess < 0.98 ? (failing || nowSuccess < 0.9 ? 'bad' : 'warn') : undefined
    // Amber while any path's last reading is over its own line: the median has no one line to compare against.
    const slowNow = over > 0
    const spanToggle = (
        <button
            type='button'
            className='k-link'
            aria-label={t.spanSwitch(t.spans[span], t.spans[span === 'day' ? 'week' : 'day'])}
            onClick={() => setSpan(span === 'day' ? 'week' : 'day')}
        >
            {t.spans[span]}
        </button>
    )
    const trend = (values: (number | null)[], tone: 'warn' | 'bad' | undefined, label: string, bars = false) => {
        const known = values.filter((v) => v != null).length
        return known < TREND_FROM ? (
            <span className='k-collecting'>
                {en.kit.collecting(known)} · {en.kit.trendAfter}
            </span>
        ) : (
            <Sparkline
                values={values}
                tone={tone}
                ariaLabel={label}
                bars={bars}
            />
        )
    }

    const machineIssue = items.find((i) => i.machine)
    const relays = machines.filter((m) => m.kind === 'relay')
    const legs = relays.flatMap((m) => m.relay?.links.flatMap((l) => Object.values(l.ms ?? {})) ?? [])
    const legRange = legs.length ? t.legs(Math.round(Math.min(...legs)), Math.round(Math.max(...legs))) : null
    const certs = machines
        .filter((m) => m.joined && m.cert_days != null)
        .sort((a, b) => (a.cert_days ?? 0) - (b.cert_days ?? 0))
    const nearest = certs[0]
    const certTone = nearest && (nearest.cert_days ?? 0) < CERT_WARN ? 'warn' : undefined
    const last = backups?.last_local
    const copies = [
        backups?.last_bucket?.ok && t.bucketWord,
        backups?.mirror && backups.last_mirror?.ok && t.mirrorWord,
    ]
    const verified = [backups?.verified?.bucket, backups?.verified?.mirror].filter((o) => o?.ok).map((o) => o?.at ?? 0)
    const snapshotTone =
        backups && (!last || backups.last_bucket?.ok === false || (backups.mirror && backups.last_mirror?.ok === false))
            ? 'warn'
            : undefined
    const inGroups = groups.filter((g) => g.devices.length > 0)

    return (
        <section
            className='ov-kpis'
            aria-label={t.glance}
        >
            <KpiTile
                wide
                loading={history.isPending}
                label={t.success}
                meta={spanToggle}
                tone={successTone}
                value={nowSuccess != null ? (nowSuccess * 100).toFixed(1) : en.common.none}
                unit={nowSuccess != null && '%'}
                delta={
                    nowSuccess != null &&
                    beforeSuccess != null &&
                    t.vsBefore(signed((nowSuccess - beforeSuccess) * 100, 1), t.before[span])
                }
                trend={trend(success, successTone, t.successTrend(t.spans[span]))}
                sub={
                    successTone && failing
                        ? failing.title
                        : h &&
                          [n.paths > 0 && t.pathsN(n.paths), t.readingsBy(h.now.readings, canaries.join(' and '))]
                              .filter(Boolean)
                              .join(' · ')
                }
            />
            <KpiTile
                wide
                loading={history.isPending}
                label={t.latency}
                meta={t.spans[span]}
                tone={slowNow ? 'warn' : undefined}
                value={nowMs != null ? Math.round(nowMs) : en.common.none}
                unit={nowMs != null && 'ms'}
                delta={
                    nowMs != null && beforeMs != null && t.vsBefore(`${signed(nowMs - beforeMs)} ms`, t.before[span])
                }
                trend={trend(latency, slowNow ? 'warn' : undefined, t.latencyTrend(t.spans[span]))}
                sub={slowNow ? t.overSlow(over) : t.p50}
            />
            <KpiTile
                wide
                loading={history.isPending}
                label={t.traffic}
                meta={t.spans[span]}
                value={movedValue ?? en.common.none}
                unit={movedValue != null && movedUnit}
                delta={
                    nowBytes != null &&
                    beforeBytes != null &&
                    t.vsBefore(`${signed((nowBytes - beforeBytes) / movedScale, 1)} ${movedUnit}`, t.before[span])
                }
                trend={nowBytes != null && trend(moved, undefined, t.trafficTrend(t.spans[span]), true)}
                sub={nowBytes != null ? t.trafficSub : t.noTraffic}
            />
            <KpiTileLink
                to='/machines'
                label={t.healthy}
                value={n.healthy}
                unit={t.of(n.joined)}
                tone={n.bad ? 'bad' : n.healthy < n.joined ? 'warn' : undefined}
                sub={
                    machineIssue
                        ? `${machineIssue.machine}: ${machineIssue.detail ?? ''}`
                        : n.machines > n.joined
                          ? t.notJoined(n.machines - n.joined)
                          : t.allOnTime
                }
            />
            <KpiTileLink
                to='/topology'
                label={t.relays}
                value={n.relaysLive}
                unit={t.of(n.relays)}
                tone={n.relaysBurnt ? 'bad' : undefined}
                sub={[legRange, n.relaysBurnt ? t.burnt(n.relaysBurnt) : t.noneBurnt].filter(Boolean).join(' · ')}
            />
            <KpiTileLink
                to='/devices'
                label={t.devices}
                value={devices.length}
                sub={inGroups.map((g) => `${g.name} ${g.devices.length}`).join(' · ') || undefined}
            />
            <KpiTileLink
                to='/settings/backups'
                label={t.snapshot}
                loading={!backups}
                tone={snapshotTone}
                value={last ? age(last.at)[0] : en.common.none}
                unit={last ? age(last.at)[1] : undefined}
                sub={
                    last && !last.ok
                        ? last.said
                        : [
                              copies.filter(Boolean).join(t.and) || t.hereOnly,
                              verified.length && t.verifiedAt(clock(Math.max(...verified))),
                          ]
                              .filter(Boolean)
                              .join(' · ')
                }
            />
            {nearest ? (
                <KpiTileLink
                    to='/machines/$name'
                    params={{name: nearest.name}}
                    label={t.cert}
                    tone={certTone}
                    value={nearest.cert_days}
                    unit={t.days}
                    sub={t.on(nearest.name)}
                />
            ) : (
                <KpiTile
                    label={t.cert}
                    value={en.common.none}
                    sub={t.noCert}
                />
            )}
        </section>
    )
}

/** "02:10" today, "Yesterday 03:00", "2 Dec 18:40": local, as the operator reads a clock. */
function clock(at: number, now = new Date()) {
    const d = new Date(at * 1000)
    const time = d.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
    const days = Math.round(
        (new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000,
    )
    if (days === 0) return time
    if (days === 1) return t.yesterday(time)
    return `${d.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})} ${time}`
}

function Groups({machines}: {machines: Machine[]}) {
    const groups = useSuspenseQuery(groupsQuery).data.filter((g) => g.servers.length > 0)
    const devices = groups.reduce((sum, g) => sum + g.devices.length, 0)
    const skip = useIndirect()
    if (!groups.length) return null
    return (
        <>
            <SectionHeader
                title={t.groupsTitle}
                meta={`${t.groups(groups.length)} · ${t.groupDevices(devices)}`}
                actions={
                    <Link
                        to='/topology'
                        className={buttonClass({variant: 'ghost', size: 'sm'})}
                    >
                        {en.nav.topology}
                        <ArrowRight className='k-icon k-icon--sm' />
                    </Link>
                }
            />
            <div className='ov-groups'>
                {groups.map((g) => {
                    const mine = machines.filter((m) => g.servers.includes(m.name) || g.relays.includes(m.name))
                    // Devices' paths: a relay's, and its servers' only while devices reach them too (direct).
                    const paths = devicePaths(mine, skip)
                    const failing = paths.filter((p) => p !== 'ok' && p !== 'off').length
                    return (
                        <Card
                            key={g.name}
                            title={g.name}
                            meta={t.groupDevices(g.devices.length)}
                            actions={
                                !paths.length ? (
                                    <span className='ov-state'>{g.live ? t.noReading : t.notLive}</span>
                                ) : failing ? (
                                    <StatusText
                                        tone='bad'
                                        icon={CircleX}
                                        className='ov-state'
                                    >
                                        {t.pathsFailing(failing, paths.length)}
                                    </StatusText>
                                ) : (
                                    <span className='ov-state'>{t.allThrough(paths.length)}</span>
                                )
                            }
                        >
                            <CardBody>
                                <GroupChain
                                    group={g}
                                    machines={machines}
                                />
                            </CardBody>
                        </Card>
                    )
                })}
            </div>
        </>
    )
}

const ICONS: Record<string, LucideIcon> = {
    publish: Upload,
    'auto-apply': RefreshCw,
    rollout: Layers,
    renewal: RotateCcw,
    snapshot: Archive,
    verify: ShieldCheck,
    rename: Pencil,
}

/** An activity line as the timeline draws it: what in bold, then the rest, a way in, and its time. */
function Line({a}: {a: Activity}) {
    const [head = a.said, ...rest] = a.said.split(': ')
    const tail = rest.join(': ')
    const tone = a.outcome === 'failed' ? 'bad' : a.outcome === 'warning' ? 'warn' : undefined
    const icon =
        a.kind === 'check'
            ? a.outcome === 'failed'
                ? CircleX
                : a.outcome === 'warning'
                  ? TriangleAlert
                  : Check
            : (ICONS[a.kind === 'deployment' ? (a.what ?? '') : a.kind] ?? Upload)
    const names = a.machines ?? []
    const on = names.length > 3 ? t.machinesN(names.length) : names.join(', ')
    const what =
        a.kind === 'snapshot' ? (
            <>
                <strong>{t.snapshotTaken}</strong> {t.reasons[a.what as keyof typeof t.reasons] ?? ''}
            </>
        ) : a.kind === 'verify' ? (
            <strong>{tone ? t.verifyFailed : t.verified}</strong>
        ) : (
            <>
                <strong>{head}</strong>
                {tail && ` · ${tail}`}
            </>
        )
    const meta =
        a.kind === 'snapshot' || a.kind === 'verify' ? (
            tail || a.said
        ) : a.kind === 'deployment' ? (
            <>
                {on && `${t.on(on)} · `}
                <Link
                    to='/apply'
                    className='k-link'
                >
                    {t.openApply}
                </Link>
            </>
        ) : a.kind === 'check' ? (
            <Link
                to='/checks'
                className='k-link'
            >
                {t.openCheck}
            </Link>
        ) : (
            on && t.on(on)
        )
    return (
        <ActivityRow
            icon={icon}
            tone={tone}
            meta={meta}
            time={now() - a.at < 6 * 3600 ? ago(a.at) : clock(a.at)}
        >
            {what}
        </ActivityRow>
    )
}

const SHOWN = 6
const now = () => Date.now() / 1000

function ActivityCard({activity}: {activity: Activity[]}) {
    const shown = activity.slice(0, SHOWN)
    const today = new Date().toDateString()
    const yesterday = new Date((now() - 86_400) * 1000).toDateString()
    const days = new Set(shown.map((a) => new Date(a.at * 1000).toDateString()))
    const span = [...days].every((d) => d === today)
        ? t.today
        : [...days].every((d) => d === today || d === yesterday)
          ? t.todayYesterday
          : t.lately
    return (
        <Card
            title={t.activity}
            meta={shown.length > 0 && span}
            actions={
                <Link
                    to='/apply'
                    className={buttonClass({variant: 'ghost', size: 'sm'})}
                >
                    {t.allDeployments}
                </Link>
            }
        >
            {shown.length ? (
                <CardBody>
                    <ol className='k-timeline'>
                        {shown.map((a) => (
                            <Line
                                key={`${a.at}-${a.kind}-${a.what ?? ''}-${a.said}`}
                                a={a}
                            />
                        ))}
                    </ol>
                </CardBody>
            ) : (
                <Quiet>{t.noActivity}</Quiet>
            )}
        </Card>
    )
}

function UpdatesCard({machines}: {machines: Machine[]}) {
    const network = useSuspenseQuery(networkQuery).data
    const waves = useRollout()
    const [updating, setUpdating] = useState(false)
    const [updatingApps, setUpdatingApps] = useState(false)
    const out = outRelease(network, machines)
    const groups = byRelease(machines)
    // The cover apps, on dotdash-utils' releases: a row of their own, but while a rollout moves them (the waves' row).
    const apps = machines.filter((m) => m.kind === 'app')
    const appsOut = outRelease(network, machines, ['app'])
    const appsCurrent = !!appsOut && !appsOut.behind
    const appsShown = apps.length > 0 && !apps.some((m) => waves && m.name in waves.to)
    const [main, ...others] = groups
    const facts = [
        main && t.onVersion(main[1].length, main[0]),
        ...others.map(([v, ms]) => {
            const h = ms.filter((m) => held(m, network))
            return ms.length === 1 && h.length === 1 ? t.holds(ms[0]?.name ?? '', v) : t.onVersion(ms.length, v)
        }),
    ]
    // Every machine on the newest: nothing to update, so no button, and a bar of one release says nothing.
    const current = !!out && !out.behind && groups.length > 0
    return (
        <Card
            title={t.updates}
            actions={
                <Link
                    to='/settings/updates'
                    className={buttonClass({variant: 'ghost', size: 'sm'})}
                >
                    {en.nav.settings}
                </Link>
            }
            foot={
                <>
                    <Clock className='k-icon k-icon--sm' />
                    {network.hold_updates ? t.heldAll : out?.behind ? t.tonight(SCHEDULE) : t.nightly(SCHEDULE)}
                </>
            }
        >
            {/* A release going out in waves, in place of what is available: the same release. */}
            {waves && (
                <ul className='k-rows'>
                    <WavesRow
                        rollout={waves}
                        level={3}
                    />
                </ul>
            )}
            <RowList>
                {!waves && (
                    <div className='k-row'>
                        <span className={cn('k-row__lead k-update__icon', current && 'k-update__icon--done')}>
                            {current ? <CircleCheck className='k-icon' /> : <CircleArrowUp className='k-icon' />}
                        </span>
                        <div className='k-row__main'>
                            <span className='k-row__title'>
                                {!out ? t.noneRead : current ? t.upToDate : t.available(out.version)}
                            </span>
                            <span className='k-row__meta'>{facts.filter(Boolean).join(' · ') || t.noneRunning}</span>
                        </div>
                        {!current && (
                            <button
                                type='button'
                                className={buttonClass({size: 'sm'})}
                                onClick={() => setUpdating(true)}
                            >
                                {t.update}
                            </button>
                        )}
                    </div>
                )}
                {appsShown && (
                    <div className='k-row'>
                        <span className={cn('k-row__lead k-update__icon', appsCurrent && 'k-update__icon--done')}>
                            {appsCurrent ? <CircleCheck className='k-icon' /> : <CircleArrowUp className='k-icon' />}
                        </span>
                        <div className='k-row__main'>
                            <span className='k-row__title'>
                                {[
                                    en.network.kindRelease.app,
                                    !appsOut ? t.noneRead : appsCurrent ? t.upToDate : t.available(appsOut.version),
                                ].join(' · ')}
                            </span>
                            <span className='k-row__meta'>
                                {byRelease(apps, ['app'])
                                    .map(([v, ms]) => t.appsOn(ms.length, v))
                                    .join(' · ') || t.noneRunning}
                            </span>
                        </div>
                        {!appsCurrent && (
                            <button
                                type='button'
                                className={buttonClass({size: 'sm'})}
                                onClick={() => setUpdatingApps(true)}
                            >
                                {t.update}
                            </button>
                        )}
                    </div>
                )}
                {groups.length > (current ? 1 : 0) && (
                    <div className='k-row flex-col items-stretch gap-2 py-3.5'>
                        <VersionBar
                            machines={machines}
                            network={network}
                        />
                    </div>
                )}
            </RowList>
            <UpdateDialog
                open={updating}
                onOpenChange={setUpdating}
            />
            <UpdateDialog
                open={updatingApps}
                onOpenChange={setUpdatingApps}
                kind='app'
            />
        </Card>
    )
}
