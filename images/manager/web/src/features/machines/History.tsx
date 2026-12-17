import {useQuery, type UseQueryResult} from '@tanstack/react-query'
import {Eye, Pencil} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {errorText} from '@/shared/api/client'
import {cdnsQuery} from '@/features/cdns/api'
import {cdnDomain, cdnIndex} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'
import {useCdnThrough} from '@/shared/slow'
import {SectionHeader} from '@/shared/ui/Card'
import {MetricCard} from '@/shared/ui/MetricCard'
import {Picker} from '@/shared/ui/Picker'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'

import {machinesQuery, type Machine} from './api'
import {
    along,
    cards,
    change,
    coarser,
    halves,
    historyQuery,
    readingsIn,
    SHARE_STEP,
    shareOf,
    targetCards,
    throughSteps,
    total,
    type History,
    type Point,
    type Span,
    type Stat,
} from './history'
import {bytes, MetricDetailDialog, stamp, type Family} from './MetricDetail'
import {machineAt} from './Overview'

const t = en.machines.history

/** One card: what it shows, and what it opens. */
export type Item = {
    family: Family
    id: string
    title: string
    /** On hover and focus: what the title shortened, a leg's or a CDN's host. */
    hint?: string
    value: number | null
    unit?: string
    delta?: number | null
    deltaUnit?: string
    series: (number | null)[]
    foot?: ReactNode
    readings?: number
    tone?: 'warn' | 'bad'
    latency?: boolean
    /** A path's latency: the canary that read it and its target, whose own slow line it is held to. */
    canary?: string
    target?: string
}

export type Section = {key: string; title: string; meta?: string; items: Item[] | null; empty?: string}

/** The range's rename, the newest, where its time is known and falls in it. */
export function renameIn(h: History | undefined, start: number, end: number) {
    return (h?.renames ?? []).filter((r) => r.at != null && r.at >= start && r.at <= end).at(-1) ?? null
}

export function Control({label, children}: {label: string; children: ReactNode}) {
    return (
        <div className='mp-ctl'>
            <span
                className='mp-ctl__label'
                aria-hidden
            >
                {label}
            </span>
            {children}
        </div>
    )
}

/**
 * The range, the latency stat and (with two canaries or more) whose readings: the history tab's and the dialog's.
 * With `all`, every canary's readings as one is a choice too, the first, and picks ''.
 */
export function Toolbar({
    span,
    onSpan,
    stat,
    onStat,
    statOff,
    canary,
    all,
    watchers,
    onCanary,
    children,
}: {
    span: Span
    onSpan: (s: Span) => void
    stat?: Stat
    onStat?: (s: Stat) => void
    // The statistic stays, disabled, while what is shown has none (a share through).
    statOff?: boolean
    canary?: string
    all?: string
    watchers: string[]
    onCanary: (c: string) => void
    children?: ReactNode
}) {
    const picked = canary || all
    return (
        <>
            <Control label={t.range}>
                <SegmentedControl
                    aria-label={t.range}
                    value={span}
                    onChange={onSpan}
                    options={(['day', 'week', 'month'] as const).map((s) => ({value: s, label: t.spans[s]}))}
                />
            </Control>
            {children}
            {stat && onStat && (
                <Control label={t.stat}>
                    <SegmentedControl
                        aria-label={t.stat}
                        value={stat}
                        onChange={onStat}
                        disabled={statOff}
                        options={(['p50', 'p90', 'max'] as const).map((s) => ({value: s, label: t.stats[s]}))}
                    />
                </Control>
            )}
            {watchers.length > 1 && picked && (
                <Control label={t.canary}>
                    <Picker
                        aria-label={t.canary}
                        icon={Eye}
                        value={picked}
                        onChange={(c) => onCanary(c === all ? '' : c)}
                        options={[...(all ? [all] : []), ...watchers].map((c) => ({value: c}))}
                    />
                </Control>
            )}
        </>
    )
}

/**
 * Trends, where the overview is now: sections of cards (paths as one canary read them, upstreams, legs, its devices;
 * on a canary's page, its targets), each with its latest value, its change since the range before and its trend. A
 * card opens the chart behind it, in a dialog.
 */
export function MachineHistory({machine: m}: {machine: Machine}) {
    const [span, setSpan] = useState<Span>('day')
    const [stat, setStat] = useState<Stat>('p50')
    const [picked, setPicked] = useState<string | null>(null)
    const [open, setOpen] = useState<{family: Family; id: string} | null>(null)
    const own = m.kind === 'canary'
    const watchers = own ? [] : (m.watched_by ?? [])
    const canary = picked && watchers.includes(picked) ? picked : watchers[0]
    const q = useQuery(historyQuery(m.name, span, canary))
    const all = useQuery(machinesQuery).data ?? []
    const cdnThrough = useCdnThrough()
    // A CDN's own line, by its hosts, else the default.
    const lines = new Map((useQuery(cdnsQuery).data ?? []).flatMap((c) => c.hosts.map((x) => [x.host, c.line])))
    const lineOf = (host: string) => lines.get(host) ?? cdnThrough
    const parts = q.data && halves(q.data, span)
    // Trends by the hour or more: canaries read about hourly, and a reading alone in its step reads as noise.
    const trend = parts && coarser(parts.current, SHARE_STEP[span])
    const rename = parts ? renameIn(q.data, parts.current.start, parts.current.end) : null
    const sections =
        parts && trend ? sectionsOf(m, all, parts.current, parts.previous, trend, stat, lineOf, canary) : null
    const marker = (label: boolean) =>
        rename?.at != null && trend
            ? {
                  at: (rename.at - trend.start) / Math.max(1, trend.end - trend.start),
                  label: label ? t.renamedMark(rename.was, m.name) : undefined,
              }
            : undefined
    const first = sections?.flatMap((s) => s.items ?? [])[0]
    return (
        <div>
            <div className='mp-toolbar'>
                <Toolbar
                    span={span}
                    onSpan={setSpan}
                    stat={stat}
                    onStat={setStat}
                    canary={canary}
                    watchers={watchers}
                    onCanary={setPicked}
                />
            </div>
            {rename?.at != null && (
                <p className='mp-renamed'>
                    <Pencil className='k-icon k-icon--sm' />
                    <span>
                        {t.renamedFrom} <b>{rename.was}</b> {t.on(stamp(rename.at))}
                    </span>
                    <span className='k-sep'>·</span>
                    <span>{t.carriesOn}</span>
                </p>
            )}
            <Sections
                q={q}
                sections={sections ?? skeleton(m)}
                span={span}
                marker={(c) => marker(c === first)}
                onOpen={(c) => setOpen({family: c.family, id: c.id})}
            />
            {open && (
                <MetricDetailDialog
                    machine={m}
                    family={open.family}
                    id={open.id}
                    span={span}
                    stat={stat}
                    canary={canary}
                    onClose={() => setOpen(null)}
                />
            )}
        </div>
    )
}

/**
 * A history tab's sections of cards, each card its latest value, its change since the range before and its trend,
 * and a click opening its chart; while the history loads, a skeleton of each.
 */
export function Sections({
    q,
    sections,
    span,
    marker,
    onOpen,
}: {
    q: UseQueryResult<History>
    sections: Section[]
    span: Span
    marker?: (c: Item) => {at: number; label?: ReactNode} | undefined
    onOpen: (c: Item) => void
}) {
    if (q.isError && !q.data) return <p className='k-status--bad mt-6'>{errorText(q.error)}</p>
    return (
        <div style={{opacity: q.isPlaceholderData ? 0.5 : 1}}>
            {sections.map((s, i) => (
                <section
                    key={s.key}
                    aria-label={s.title}
                    className='mp-section'
                >
                    <SectionHeader
                        title={s.title}
                        meta={i === 0 && s.meta ? `${s.meta} · ${t.before[span]}` : s.meta}
                    />
                    {s.items && !s.items.length ? (
                        <p className='k-quiet'>{s.empty ?? t.none}</p>
                    ) : (
                        <div className='k-metrics'>
                            {s.items
                                ? s.items.map((c) => (
                                      <MetricCard
                                          key={`${c.family}/${c.id}`}
                                          title={c.title}
                                          hint={c.hint}
                                          value={c.value}
                                          unit={c.unit}
                                          delta={c.delta}
                                          deltaUnit={c.deltaUnit}
                                          series={c.series}
                                          seriesLabel={t.trend(c.title, t.spans[span])}
                                          bars={c.family === 'traffic'}
                                          foot={c.foot}
                                          readings={c.readings}
                                          tone={c.tone}
                                          latency={c.latency}
                                          canary={c.canary}
                                          target={c.target}
                                          marker={marker?.(c)}
                                          onClick={() => onOpen(c)}
                                      />
                                  ))
                                : [0, 1, 2].map((k) => (
                                      <MetricCard
                                          key={k}
                                          title=''
                                          value=''
                                          loading
                                      />
                                  ))}
                        </div>
                    )}
                </section>
            ))}
        </div>
    )
}

/** The sections a kind has, before its history is in. */
function skeleton(m: Machine): Section[] {
    const titles =
        m.kind === 'canary'
            ? [t.groups.target]
            : m.kind === 'server'
              ? [t.groups.upstream, t.groups.path]
              : [t.groups.path, t.groups.leg]
    return titles.map((title) => ({key: title, title, items: null}))
}

/** A leg's `<group>/<host>` as "group · server", the host its hint; a host no machine has stays as it is. */
/**
 * A leg's name, its host on hover: its group, the one leg there of ids (the legs shown beside it); of several, each by
 * its server's name, else its host. The host is the name the relay dials, often not the server's domain.
 */
export function legTitle(id: string, all: Machine[], ids: string[] = [id]) {
    const [group = id, host = ''] = id.split('/')
    const alone = ids.filter((i) => i.split('/')[0] === group).length <= 1
    const name = machineAt(host, all)
    return {title: alone ? group : `${group} · ${name ?? host}`, hint: host || undefined}
}

/** The ids under a family, from a history's series: `<family>/<id>`, not its `/ms`. */
const idsOf = (h: History, family: string) =>
    [
        ...new Set(
            Object.keys(h.series)
                .filter((n) => n.startsWith(`${family}/`) && !n.endsWith('/ms'))
                .map((n) => n.slice(family.length + 1)),
        ),
    ].sort()

/** Its mean over a history's points, by their readings. */
const avg = (ps: Point[]) => {
    const n = ps.reduce((sum, p) => sum + p.n, 0)
    return n ? ps.reduce((sum, p) => sum + p.mean * p.n, 0) / n : null
}

function sectionsOf(
    m: Machine,
    all: Machine[],
    current: History,
    previous: History,
    trend: History,
    stat: Stat,
    lineOf: (host: string) => number,
    canary?: string,
) {
    if (m.kind === 'canary') {
        const items = targetCards(current, previous, trend).map((c): Item => {
            const paths = idsOf(current, `path/${c.id}`)
            const latest = paths
                .map((p) => current.series[`path/${c.id}/${p}/ms`]?.at(-1)?.[stat])
                .filter((v): v is number => v != null)
            return {
                family: 'target',
                id: c.id,
                title: c.id.replace('@', ' · '),
                value: c.share,
                unit: t.units.through,
                delta: c.delta,
                deltaUnit: '',
                series: c.trend,
                foot: t.targetFoot(paths.length, latest.length ? Math.round(Math.min(...latest)) : null),
                readings: Math.max(0, ...paths.map((p) => readingsIn(current, `path/${c.id}/${p}`))),
                tone: c.latest != null && c.latest < 100 ? 'bad' : undefined,
            }
        })
        return [
            {key: 'target', title: t.groups.target, meta: t.metas.target, items},
            ...machineSection(current, previous, trend),
        ]
    }
    const latency = (family: 'path' | 'upstream' | 'leg') =>
        cards(current, previous, family, stat, trend).map((c): Item => {
            const name = `${family}/${c.id}`
            const last = current.series[name]?.at(-1)
            return {
                family,
                id: c.id,
                ...(family === 'leg' ? legTitle(c.id, all, idsOf(current, 'leg')) : {title: c.id}),
                value: c.latest,
                unit: 'ms',
                delta: c.delta,
                series: c.trend,
                foot: c.share != null ? t.share[family](c.share) : undefined,
                readings: readingsIn(current, name),
                tone: last && last.mean < 1 ? 'bad' : undefined,
                latency: true,
                // A path is a canary's reading of this machine; an upstream or a leg is the machine's own, held to the default.
                ...(family === 'path' && {canary, target: m.name}),
            }
        })
    // One card per CDN, its hosts' readings as one; a host no CDN holds, its own.
    const index = cdnIndex(all)
    const byCdn = new Map<string, {name: string; hosts: string[]}>()
    // A host its server or relay no longer carries (taken out of its CDN) has no card, its readings past.
    const node = m.relay ?? m.server
    const carried = new Set(node?.cdns?.flatMap((c) => c.hosts.map((h) => h.toLowerCase())) ?? [])
    for (const id of idsOf(current, 'cdn')) {
        if (node && !carried.has(id.toLowerCase())) continue
        const known = index.get(id)
        const g = byCdn.get(known?.key ?? id) ?? {name: known?.name ?? cdnDomain(id), hosts: []}
        g.hosts.push(id)
        byCdn.set(known?.key ?? id, g)
    }
    const cdns = [...byCdn.values()].map(({name, hosts}): Item => {
        const names = hosts.map((x) => `cdn/${x}`)
        const of = (h: History) => names.flatMap((n) => h.series[n] ?? [])
        const share = shareOf(of(current))
        return {
            family: 'path',
            id: `cdn:${hosts[0]}`,
            title: t.cdnTitle(name),
            hint: hosts.join(', '),
            value: share,
            unit: t.units.through,
            delta: change(share, shareOf(of(previous))),
            deltaUnit: '',
            series: throughSteps(trend, names),
            foot: t.cdnFoot,
            readings: names.reduce((n, x) => n + readingsIn(current, x), 0),
            tone: share != null && share < lineOf(hosts[0] ?? '') ? 'bad' : undefined,
        }
    })
    const counted = (name: string, family: Family, title: string, foot?: string): Item | null => {
        const points = current.series[name]
        if (!points?.length) return null
        const before = previous.series[name] ?? []
        const id = name.split('/').at(-1) ?? name
        if (family === 'traffic') {
            const sum = (ps: Point[]) => ps.reduce((n, p) => n + total(p), 0)
            const [value, unit, scale] = bytes(sum(points))
            return {
                family,
                id,
                title,
                value,
                unit,
                delta: before.length ? (sum(points) - sum(before)) / scale : null,
                series: along(trend, trend.series[name], total),
                foot,
                readings: readingsIn(current, name),
            }
        }
        return {
            family,
            id,
            title,
            value: Math.round(points.at(-1)?.mean ?? 0),
            delta: change(avg(points), avg(before)),
            series: along(trend, trend.series[name], (p) => Math.round(p.mean * 10) / 10),
            foot,
            readings: readingsIn(current, name),
        }
    }
    // Devices on its lists move only when the roster does, so they make no trend: what a device-traffic profile
    // reads (who connected, what they moved) does.
    const devices = [
        counted('connected', 'connected', t.connected, t.connectedFoot),
        counted('traffic', 'traffic', t.traffic),
    ].filter((c): c is Item => !!c)
    const paths: Section = {
        key: 'path',
        title: t.groups.path,
        meta: canary ? t.metas.pathsBy(canary, m.watched_by?.length === 1) : undefined,
        items: [...latency('path'), ...cdns],
        empty: m.watched_by?.length ? t.none : t.unwatched,
    }
    // Its facts carry traffic once the profile is on: until a reading counts, nothing kept yet; without it, how to.
    const tail: Section[] = [
        {
            key: 'devices',
            title: t.groups.devices,
            meta: t.metas.devices,
            items: devices,
            empty: m.traffic ? t.none : t.noTraffic,
        },
        ...machineSection(current, previous, trend),
    ]
    const upstreams: Section = {
        key: 'upstream',
        title: t.groups.upstream,
        meta: t.metas.upstream,
        items: latency('upstream'),
    }
    const legs: Section = {key: 'leg', title: t.groups.leg, meta: t.metas.leg, items: latency('leg')}
    return m.kind === 'server' ? [upstreams, paths, ...tail] : [paths, legs, ...tail]
}

/**
 * Its host's CPU and Memory, in % of each facts window (observe.points): the CPU's steal in its foot, and marked at
 * its limit or when the provider takes CPU. No section without readings in range, and nothing says why.
 */
export function machineSection(current: History, previous: History, trend: History): Section[] {
    const latest = (name: string) => {
        const p = current.series[name]?.at(-1)
        return p ? Math.round(p.mean) : null
    }
    const card = (family: 'cpu' | 'mem', title: string): Item | null => {
        const value = latest(family)
        if (value == null) return null
        return {
            family,
            id: family,
            title,
            value,
            unit: '%',
            delta: change(avg(current.series[family] ?? []), avg(previous.series[family] ?? [])),
            series: along(trend, trend.series[family], (p) => Math.round(p.mean * 10) / 10),
            readings: readingsIn(current, family),
        }
    }
    const cpu = card('cpu', t.cpu)
    const steal = latest('cpu/steal')
    if (cpu) {
        const marks = [(cpu.value ?? 0) >= 90 && t.busyMark, (steal ?? 0) >= 10 && t.stealMark].filter(Boolean)
        cpu.foot = steal != null ? t.stealFoot(steal) : undefined
        if (marks.length) {
            cpu.tone = 'warn'
            cpu.hint = marks.join(' ')
        }
    }
    const items = [cpu, card('mem', t.mem)].filter((c): c is Item => !!c)
    return items.length ? [{key: 'machine', title: t.groups.machine, meta: t.metas.machine, items}] : []
}
