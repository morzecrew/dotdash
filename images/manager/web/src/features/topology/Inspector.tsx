import {cn} from '@morze/ui'
import {Link} from '@tanstack/react-router'
import {ArrowRight, Cloud, Eye, Globe, Network, RadioTower, Server, Waypoints, X, type LucideIcon} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {CdnState} from '@/features/cdns/CdnsPage'
import {exitLine, facts, figure, owner, seenLine} from '@/features/cleanip/exit'
import {Abuse, CleanIpLink, exitMeta, NoKeys, SeenAs} from '@/features/cleanip/Exit'
import {lastReading, pct} from '@/features/cdns/model'
import {agoParts, busyWord, CERT_WARN} from '@/features/machines/health'
import {LatencyDialog} from '@/features/machines/Latency'
import {slowest, type At} from '@/features/machines/latency'
import type {Schemas} from '@/shared/api/client'
import {cdnNamer, entryTags, pathLabel} from '@/shared/cdn'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {useSlow} from '@/shared/slow'
import {LINK_TONE} from '@/shared/states'
import {Button, buttonClass} from '@/shared/ui/Button'
import {Code} from '@/shared/ui/Code'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {Tip} from '@/shared/ui/Tip'

import type {Topology} from './api'
import {blocks, fastest, figureOf, type GraphNode, legState, type Machines, nameOf} from './graph'

const t = en.topology

export const ICON: Record<GraphNode['kind'], LucideIcon> = {
    relay: RadioTower,
    group: Network,
    server: Server,
    canary: Eye,
    upstream: Waypoints,
    exit: Globe,
    cdn: Cloud,
}

type Tone = 'warn' | 'bad' | 'info'
/** A figure in the 2×2: a value with its muted unit, coloured only when it is wrong; a muted dash when unknown. */
type Fig = {label: string; value?: ReactNode; unit?: string; tone?: Tone; tip?: ReactNode}
/** A section: its title, a count or a word beside it, an action at its right, then its body. */
type Section = {title?: string; count?: number; meta?: ReactNode; action?: ReactNode; body: ReactNode}
/** The sections drawn: an empty one is left out. */
const keep = (...xs: (Section | false | null | undefined | '')[]) => xs.filter((x): x is Section => !!x)

type View = {status: {text: ReactNode; tone?: Tone}; figs: Fig[]; sections: Section[]; foot?: ReactNode}

type Props = {
    node: GraphNode
    topology: Topology
    machines: Machines
    /** The ids drawn now: a row selects its node when the graph has it. */
    drawn: Set<string>
    /** Groups the control offers, for a group's "Show only". */
    group: string
    onGroup: (group: string) => void
    onSelect: (id: string) => void
    onClose: () => void
}

/** The selected node, docked beside the graph: one status line, four figures, then rows, and its way out. */
export function Inspector({node, topology, machines, drawn, group, onGroup, onSelect, onClose}: Props) {
    const name = nameOf(node)
    const Icon = ICON[node.kind]
    const [at, setAt] = useState<At | null>(null)
    const view = describe({node, topology, machines, drawn, group, onGroup, onSelect, onBreak: setAt})
    return (
        <aside
            className='tp-insp'
            aria-label={name}
        >
            <header className='tp-insp__head'>
                <span className='tp-insp__icon'>
                    <Icon className='k-icon' />
                </span>
                <div className='tp-insp__titles'>
                    <h2 className='tp-insp__name'>
                        <span className='truncate'>{name}</span>
                        <Tag>{t.kinds[node.kind]}</Tag>
                    </h2>
                    <p className='tp-insp__status'>
                        {view.status.tone ? (
                            <StatusText
                                tone={view.status.tone}
                                icon
                            >
                                {view.status.text}
                            </StatusText>
                        ) : (
                            view.status.text
                        )}
                    </p>
                </div>
                <Button
                    variant='ghost'
                    size='sm'
                    icon
                    aria-label={t.close}
                    onClick={onClose}
                >
                    <X className='k-icon' />
                </Button>
            </header>
            <div className='tp-insp__body'>
                <dl className='tp-figs'>
                    {view.figs.map((f) => (
                        <div
                            key={f.label}
                            className='tp-fig'
                        >
                            <dt className='tp-fig__label'>{f.label}</dt>
                            <dd
                                className={cn(
                                    'tp-fig__value',
                                    f.value == null && 'tp-fig__value--none',
                                    f.tone && `tp-fig__value--${f.tone}`,
                                )}
                            >
                                {f.value == null ? (
                                    en.common.none
                                ) : f.tip ? (
                                    <Tip content={f.tip}>
                                        {f.value}
                                        {f.unit && <span className='k-unit'>{f.unit}</span>}
                                    </Tip>
                                ) : (
                                    <>
                                        {f.value}
                                        {f.unit && <span className='k-unit'>{f.unit}</span>}
                                    </>
                                )}
                            </dd>
                        </div>
                    ))}
                </dl>
                {view.sections.map((s, i) => (
                    <section
                        key={s.title ?? i}
                        className='tp-sec'
                        aria-label={s.title}
                    >
                        {s.title && (
                            <h3 className='tp-sec__title'>
                                {s.title}
                                {s.count != null && <span>{s.count}</span>}
                                {s.meta && <span>{s.meta}</span>}
                                {s.action && <span className='tp-sec__action'>{s.action}</span>}
                            </h3>
                        )}
                        {s.body}
                    </section>
                ))}
            </div>
            {view.foot && <footer className='tp-insp__foot'>{view.foot}</footer>}
            {at && (
                <LatencyDialog
                    key={`${at.canary}/${at.target}/${at.path}`}
                    at={at}
                    onClose={() => setAt(null)}
                />
            )}
        </aside>
    )
}

/** A row of a section: a node in the graph selects it; one not drawn is plain. With an action, the action beside it. */
function NodeRow({
    id,
    icon: Icon,
    title,
    meta,
    end,
    action,
    drawn,
    onSelect,
}: {
    id: string
    icon: LucideIcon
    title: ReactNode
    meta?: ReactNode
    end?: ReactNode
    action?: ReactNode
    drawn: Set<string>
    onSelect: (id: string) => void
}) {
    if (action) {
        const main = (
            <>
                <span className='k-row__title'>{title}</span>
                {meta && <span className='k-row__meta'>{meta}</span>}
            </>
        )
        return (
            <div className='k-row li-insp-row'>
                <span className='k-row__lead'>
                    <Icon className='k-icon' />
                </span>
                {drawn.has(id) ? (
                    <button
                        type='button'
                        className='li-insp-row__main'
                        onClick={() => onSelect(id)}
                    >
                        {main}
                    </button>
                ) : (
                    <span className='li-insp-row__main'>{main}</span>
                )}
                {end != null && <span className='k-row__end'>{end}</span>}
                {action}
            </div>
        )
    }
    const inner = (
        <>
            <span className='k-row__lead'>
                <Icon className='k-icon' />
            </span>
            <span className='k-row__main'>
                <span className='k-row__title'>{title}</span>
                {meta && <span className='k-row__meta'>{meta}</span>}
            </span>
            {end != null && <span className='k-row__end'>{end}</span>}
        </>
    )
    if (!drawn.has(id)) return <div className='k-row'>{inner}</div>
    return (
        <button
            type='button'
            className='k-row k-row--link tp-rowbtn'
            onClick={() => onSelect(id)}
        >
            {inner}
        </button>
    )
}

const Ms = ({ms}: {ms: number}) => (
    <span>
        <span className='k-row__fig'>{ms}</span>
        <span className='k-unit'>{t.units.ms}</span>
    </span>
)

/** A relay's link to a group in its row's end: its state as drawn (legState), toned as everywhere (LINK_TONE). */
function LinkEnd({link, state, server}: {link: Schemas['GroupLink']; state: string; server?: string}) {
    if (state !== 'live') {
        const tone = LINK_TONE[state]
        const word = t.states[state] ?? state
        return tone === 'bad' || tone === 'info' ? (
            <StatusText
                tone={tone}
                icon
            >
                {word}
            </StatusText>
        ) : (
            <span className='k-muted'>{word}</span>
        )
    }
    const ms = server ? link.ms?.[server] : fastest([link])
    return ms == null ? null : <Ms ms={ms} />
}

const certFig = (days?: number | null): Fig => ({
    label: t.figs.certificate,
    value: days,
    unit: t.units.days,
    tone: days == null ? undefined : days < 7 ? 'bad' : days < CERT_WARN ? 'warn' : undefined,
})

const msFig = (label: string, ms: number | null | undefined): Fig => ({label, value: ms, unit: t.units.ms})

/** "3 minutes ago" as a figure: the number, then the rest muted. */
function agoFig(label: string, at: number | null | undefined): Fig {
    if (at == null) return {label}
    const [n = '', ...rest] = ago(at).split(' ')
    return /^\d+$/.test(n) ? {label, value: n, unit: rest.join(' ')} : {label, value: ago(at)}
}

const ratioTone = (some: number, of: number): Tone | undefined => (some === of ? undefined : some ? 'warn' : 'bad')

const open = (name: string) => (
    <Link
        to='/machines/$name'
        params={{name}}
        className={buttonClass({variant: 'secondary'})}
    >
        {t.open}
        <ArrowRight className='k-icon k-icon--sm' />
    </Link>
)

type Row = (props: Omit<Parameters<typeof NodeRow>[0], 'drawn' | 'onSelect'> & {rowKey?: string}) => ReactNode

/** The paths a reading failed, and what blocked it: red at a row's end. */
function Failing({reading: r}: {reading: Schemas['Reading']}) {
    const bad = [
        ...Object.entries(r.paths ?? {})
            .filter(([, ok]) => !ok)
            .map(([p]) => p),
        ...(r.blocked_by ? [r.blocked_by] : []),
    ]
    return bad.length ? (
        <StatusText
            tone='bad'
            icon
        >
            {bad.join(' · ')}
        </StatusText>
    ) : null
}

/**
 * Its canaries as rows, each with its newest reading of it: one per group it carries on a relay, named by the group;
 * a server is in one group, so the canary alone.
 */
function watchedBy(names: string[], target: string, machines: Machines, row: Row, server: boolean): Section | false {
    if (!names.length) return false
    const rows = names.flatMap((n) => {
        const readings = Object.entries(machines.get(n)?.readings ?? {}).filter(([k]) => k.split('@')[0] === target)
        if (!readings.length) return [row({id: `canary:${n}`, rowKey: n, icon: Eye, title: n})]
        return readings.map(([key, r]) =>
            row({
                id: `canary:${n}`,
                rowKey: `${n}/${key}`,
                icon: Eye,
                title: server ? n : `${n} · ${key.split('@')[1] ?? ''}`,
                meta: (
                    <Latencies
                        reading={r}
                        canary={n}
                        target={key}
                    />
                ),
                end: <Failing reading={r} />,
            }),
        )
    })
    return {title: t.sections.watchedBy, count: names.length, body: <div className='k-rows'>{rows}</div>}
}

/** The figure the exit gives a panel: CleanIP's purity score, else proxycheck's risk, in its tone. */
function exitFig(s: Schemas['ServerNode'], label?: string): Fig {
    const f = figure(s)
    return f
        ? {label: label ?? f.label, value: f.value, unit: t.units.of100, tip: f.tip, ...(f.tone ? {tone: f.tone} : {})}
        : {label: label ?? en.exit.purity}
}

type Ctx = Omit<Props, 'onClose'> & {onBreak: (at: At) => void}

/** What the inspector says of each kind of node, from what the page loads: the topology and the fleet's rows. */
function describe(ctx: Ctx): View {
    const {node, topology, machines, drawn, onSelect} = ctx
    const row: Row = ({rowKey, ...props}) => (
        <NodeRow
            key={rowKey ?? props.id}
            {...props}
            drawn={drawn}
            onSelect={onSelect}
        />
    )
    const m = machines.get(nameOf(node))

    if (node.kind === 'cdn') {
        const v = node.view
        const seen = v?.seen ?? []
        const canaries = new Set(seen.map((x) => x.canary)).size
        const through = new Set(seen.filter((x) => x.through).map((x) => x.canary)).size
        const share = pct(v?.through)
        const relay = topology.relays.find((r) => r.name === node.of)
        const hosts = node.cdn.hosts
        // As its page's tile reads it: "12 min ago", never ahead; red where a canary failed, which says why.
        const at = Math.max(0, ...seen.map((x) => x.at ?? 0))
        const [ago, unit] = at ? agoParts(at) : [null, undefined]
        const read = lastReading(seen)
        return {
            // Its state as the CDNs page says it, why in the tip, its share left to its tile; the kind until the
            // manager's row is read.
            status:
                v?.state === 'through'
                    ? {text: t.status.cdnThrough}
                    : v?.state === 'below'
                      ? {tone: 'bad', text: t.status.cdnBelow}
                      : {text: v ? <CdnState cdn={v} /> : en.cdns.kinds[node.cdn.kind]},
            figs: [
                {
                    label: t.figs.through,
                    value: share,
                    unit: '%',
                    tone: v && share != null && share < v.line ? 'bad' : undefined,
                    tip: v && en.cdns.page.line(v.line),
                },
                {
                    label: t.figs.canaries,
                    value: canaries ? `${through}/${canaries}` : null,
                    tone: canaries ? ratioTone(through, canaries) : undefined,
                    tip: canaries ? en.cdns.page.reach(through, canaries) : undefined,
                },
                {label: t.figs.devices, value: v && (v.pools?.length ? v.pools.join(', ') : en.cdns.everyDevice)},
                {label: t.figs.reading, value: ago, unit, tone: read?.bad ? 'bad' : undefined, tip: read?.text},
            ],
            sections: keep(
                {
                    title: t.sections.inFront,
                    body: (
                        <div className='k-rows'>
                            {row({
                                id: `${relay ? 'relay' : 'server'}:${node.of}`,
                                icon: relay ? RadioTower : Server,
                                title: node.of,
                                meta: [en.cdns.kinds[node.cdn.kind], relay?.cdn_only && en.cdns.cdnOnly]
                                    .filter(Boolean)
                                    .join(' · '),
                            })}
                        </div>
                    ),
                },
                hosts.length > 0 && {
                    title: t.sections.hosts,
                    count: hosts.length,
                    body: (
                        <div className='k-rows'>
                            {hosts.map((host) => {
                                const h = v?.hosts.find((x) => x.host === host)
                                return row({
                                    id: `host:${host}`,
                                    icon: Cloud,
                                    title: <Code value={host} />,
                                    // One host's share is the CDN's, in its tile.
                                    meta: v && h && hosts.length > 1 && <CdnState cdn={{...h, line: v.line}} />,
                                })
                            })}
                        </div>
                    ),
                },
            ),
            foot: v && (
                <Link
                    to='/cdns/$id'
                    params={{id: v.id}}
                    className={buttonClass({variant: 'secondary'})}
                >
                    {t.openCdn}
                    <ArrowRight className='k-icon k-icon--sm' />
                </Link>
            ),
        }
    }

    if (node.kind === 'relay') {
        const r = node.relay
        const live = r.links.filter((l) => l.state === 'live').length
        const devices = r.links.map((l) => l.devices).filter((d): d is number => d != null)
        const role = [
            r.spare && t.role.spare,
            r.standby === true && t.role.standby,
            Array.isArray(r.standby) && r.standby.length > 0 && t.role.standbyIn(r.standby.join(', ')),
            r.standing_in_for && t.role.standsIn(r.standing_in_for),
            r.cdn_only && t.role.cdnOnly,
            !!r.off?.length && t.role.off(r.off.map((p) => pathLabel(p, cdnNamer(machines.values()))).join(', ')),
            r.via.length > 0 && t.role.through(r.via.join(', '), r.via_link),
        ].filter((x): x is string => !!x)
        const figure = figureOf(node, topology, machines)
        return {
            status: r.burnt
                ? {tone: 'bad', text: t.status.burnt}
                : m?.down
                  ? {tone: 'bad', text: t.status.down}
                  : busyWord(m)
                    ? {tone: 'info', text: busyWord(m) ?? ''}
                    : !r.facts
                      ? {text: t.status.waiting}
                      : r.burnt_for?.length
                        ? {tone: 'warn', text: t.status.burntFor(r.burnt_for.join(', '))}
                        : r.links.length
                          ? {tone: figure?.tone, text: t.status.relayLive(live, r.links.length)}
                          : {text: t.status.noGroups},
            figs: [
                msFig(t.figs.fastestLeg, fastest(r.links)),
                {label: t.figs.devices, value: devices.length ? devices.reduce((a, b) => a + b, 0) : null},
                certFig(m?.cert_days),
                {label: t.figs.release, value: m?.release},
            ],
            sections: keep(
                r.links.length > 0 && {
                    title: t.sections.carries,
                    count: r.links.length,
                    body: (
                        <div className='k-rows'>
                            {r.links.map((l) => {
                                const servers = topology.servers.filter((s) => s.group === l.group).length
                                return row({
                                    id: `group:${l.group}`,
                                    icon: Network,
                                    title: l.group,
                                    meta: [
                                        topology.devices?.[l.group] != null &&
                                            t.devices(topology.devices[l.group] ?? 0),
                                        t.servers(servers),
                                    ]
                                        .filter(Boolean)
                                        .join(' · '),
                                    end: (
                                        <LinkEnd
                                            link={l}
                                            state={legState(l, machines)}
                                        />
                                    ),
                                })
                            })}
                        </div>
                    ),
                },
                (r.entry_host || !!r.entries?.length) && {
                    title: t.sections.entry,
                    body: (
                        <div className='tp-sec__body'>
                            {r.entry_host && <Code value={r.entry_host} />}
                            {!!r.entries?.length && (
                                <span className='k-t-meta'>
                                    {entryTags(r.entries ?? [], r.cdns ?? [], cdnNamer(machines.values())).map(
                                        ({label, host}, i) => (
                                            <span key={label}>
                                                {i > 0 && ', '}
                                                {host ? <Tip content={host}>{label}</Tip> : label}
                                            </span>
                                        ),
                                    )}
                                </span>
                            )}
                        </div>
                    ),
                },
                role.length > 0 && {
                    title: t.sections.role,
                    body: (
                        <div className='tp-sec__body'>
                            {role.map((line) => (
                                <span
                                    key={line}
                                    className='k-dim'
                                >
                                    {line}
                                </span>
                            ))}
                        </div>
                    ),
                },
                watchedBy(node.watchedBy, r.name, machines, row, false),
            ),
            foot: open(r.name),
        }
    }

    if (node.kind === 'server') {
        const s = node.server
        const ups = Object.entries(s.upstreams ?? {})
        const up = ups.filter(([, u]) => u.alive).length
        const delays = ups.flatMap(([, u]) => (u.alive && u.delay_ms != null ? [u.delay_ms] : []))
        const carriers = topology.relays.flatMap((r) =>
            r.links.filter((l) => l.group === s.group).map((link) => ({relay: r, link})),
        )
        const line = exitLine(s)
        const shared = s.exit_ip
            ? topology.servers.filter((x) => x.exit_ip === s.exit_ip && x.name !== s.name).map((x) => x.name)
            : []
        const brief = [facts(s).looks, facts(s).origin, owner(s).name].filter(Boolean).join(' · ')
        return {
            status: s.burnt
                ? {tone: 'bad', text: t.status.burnt}
                : m?.down
                  ? {tone: 'bad', text: t.status.down}
                  : busyWord(m)
                    ? {tone: 'info', text: busyWord(m) ?? ''}
                    : !s.facts
                      ? {text: t.status.waiting}
                      : ups.length
                        ? {tone: ratioTone(up, ups.length), text: t.status.upstreamsUp(up, ups.length)}
                        : {text: t.status.noUpstreams},
            figs: [
                msFig(t.figs.fastestUpstream, delays.length ? Math.min(...delays) : null),
                {label: t.figs.relays, value: carriers.length},
                certFig(m?.cert_days),
                exitFig(s, figure(s)?.label === en.exit.purity ? en.exit.exitPurity : undefined),
            ],
            sections: keep(
                ups.length > 0 && {
                    title: t.sections.upstreams,
                    count: ups.length,
                    body: (
                        <div className='k-rows'>
                            {ups.map(([tag, u]) =>
                                row({
                                    id: tag === line && s.exit_ip ? `exit:${s.exit_ip}` : `upstream:${s.name}/${tag}`,
                                    icon: Waypoints,
                                    title: tag,
                                    end: !u.alive ? (
                                        <StatusText
                                            tone='bad'
                                            icon
                                        >
                                            {t.down}
                                        </StatusText>
                                    ) : u.delay_ms != null ? (
                                        <Ms ms={u.delay_ms} />
                                    ) : null,
                                }),
                            )}
                        </div>
                    ),
                },
                carriers.length > 0 && {
                    title: t.sections.carriedBy,
                    count: carriers.length,
                    body: (
                        <div className='k-rows'>
                            {carriers.map(({relay, link}) =>
                                row({
                                    id: `relay:${relay.name}`,
                                    icon: RadioTower,
                                    title: relay.name,
                                    end: (
                                        <LinkEnd
                                            link={link}
                                            state={legState(link, machines)}
                                            server={s.name}
                                        />
                                    ),
                                }),
                            )}
                        </div>
                    ),
                },
                (s.domain || !!s.serves?.length) && {
                    title: t.sections.serves,
                    body: (
                        <div className='tp-sec__body'>
                            <dl className='k-kv'>
                                {s.domain && (
                                    <>
                                        <dt>{t.rows.address}</dt>
                                        <dd>
                                            <Code value={t.port(s.domain, s.port)} />
                                        </dd>
                                    </>
                                )}
                                {!!s.serves?.length && (
                                    <>
                                        <dt>{t.rows.paths}</dt>
                                        <dd className='k-dim text-[13px]'>{s.serves.join(' · ')}</dd>
                                    </>
                                )}
                            </dl>
                        </div>
                    ),
                },
                !!s.exit && {
                    title: en.exit.title,
                    meta: line ? en.exit.via(line) : undefined,
                    action: <CleanIpLink exit={s.exit} />,
                    body: (
                        <div className='tp-sec__body'>
                            <Code value={s.exit} />
                            {brief && <span className='k-t-meta'>{brief}</span>}
                            {seenLine(s) && <span className='k-t-meta k-status--warn'>{seenLine(s)}</span>}
                            <Abuse
                                server={s}
                                compact
                            />
                            {!s.exit_check && !s.exit_ipapi && <NoKeys compact />}
                            {shared.length > 0 && (
                                <span className='k-t-meta'>
                                    {en.exit.alsoUses}:{' '}
                                    {shared.map((name, i) => (
                                        <span key={name}>
                                            {i > 0 && ', '}
                                            {drawn.has(`server:${name}`) ? (
                                                <button
                                                    type='button'
                                                    className='k-link'
                                                    onClick={() => onSelect(`server:${name}`)}
                                                >
                                                    {name}
                                                </button>
                                            ) : (
                                                name
                                            )}
                                        </span>
                                    ))}
                                </span>
                            )}
                        </div>
                    ),
                },
                watchedBy(node.watchedBy, s.name, machines, row, true),
            ),
            foot: open(s.name),
        }
    }

    if (node.kind === 'group') {
        const carriers = topology.relays.flatMap((r) =>
            r.links.filter((l) => l.group === node.name).map((link) => ({relay: r, link})),
        )
        const live = carriers.filter((c) => c.link.state === 'live').length
        const servers = topology.servers.filter((s) => s.group === node.name)
        const isDown = (s: Schemas['ServerNode']) => s.burnt || !!machines.get(s.name)?.down
        const down = servers.filter(isDown).length
        const figure = figureOf(node, topology, machines)
        return {
            status: down
                ? {tone: down === servers.length ? 'bad' : 'warn', text: t.status.serversDown(down, servers.length)}
                : figure?.tone
                  ? {tone: figure.tone, text: t.status.noRelayLive}
                  : carriers.length
                    ? {tone: ratioTone(live, carriers.length), text: t.status.relaysLive(live, carriers.length)}
                    : {text: t.status.noRelays},
            figs: [
                {
                    label: t.figs.serversUp,
                    value: servers.length ? `${servers.length - down}/${servers.length}` : null,
                    tone: servers.length ? ratioTone(servers.length - down, servers.length) : undefined,
                },
                {
                    label: t.figs.relaysLive,
                    value: carriers.length ? `${live}/${carriers.length}` : null,
                    tone: carriers.length ? ratioTone(live, carriers.length) : undefined,
                },
                {label: t.figs.devices, value: topology.devices?.[node.name] ?? null},
                msFig(t.figs.fastestLeg, fastest(carriers.map((c) => c.link))),
            ],
            sections: keep(
                servers.length > 0 && {
                    title: t.sections.servers,
                    count: servers.length,
                    body: (
                        <div className='k-rows'>
                            {servers.map((s) => {
                                const sm = machines.get(s.name)
                                const fig = figureOf(
                                    {id: `server:${s.name}`, kind: 'server', server: s, watchedBy: []},
                                    topology,
                                    machines,
                                )
                                return row({
                                    id: `server:${s.name}`,
                                    icon: Server,
                                    title: s.name,
                                    meta:
                                        isDown(s) && sm?.services != null && sm.running != null
                                            ? t.rows.running(sm.running, sm.services)
                                            : undefined,
                                    end: fig?.tone ? (
                                        <StatusText
                                            tone={fig.tone}
                                            icon
                                        >
                                            {fig.text}
                                        </StatusText>
                                    ) : fig?.ms != null ? (
                                        <Ms ms={fig.ms} />
                                    ) : (
                                        fig?.text
                                    ),
                                })
                            })}
                        </div>
                    ),
                },
                carriers.length > 0 && {
                    title: t.sections.relays,
                    count: carriers.length,
                    body: (
                        <div className='k-rows'>
                            {carriers.map(({relay, link}) =>
                                row({
                                    id: `relay:${relay.name}`,
                                    icon: RadioTower,
                                    title: relay.name,
                                    end: (
                                        <LinkEnd
                                            link={link}
                                            state={legState(link, machines)}
                                        />
                                    ),
                                }),
                            )}
                        </div>
                    ),
                },
            ),
            foot: topology.groups.length > 1 && ctx.group !== node.name && (
                <Button
                    variant='secondary'
                    onClick={() => ctx.onGroup(node.name)}
                >
                    {t.showOnly(node.name)}
                </Button>
            ),
        }
    }

    if (node.kind === 'canary') {
        const readings = Object.entries(m?.readings ?? {})
        const paths = readings.flatMap(([, r]) => Object.values(r.paths ?? {}))
        const through = paths.filter(Boolean).length
        const blocked = readings.filter(([, r]) => blocks(r))
        const first = blocked[0]
        const firstTarget = first?.[0].split('@')[0]
        const cause = blocked.find(([, r]) => r.blocked_by)?.[1]
        return {
            status:
                m?.internet === false
                    ? {tone: 'bad', text: t.status.offline}
                    : firstTarget
                      ? {tone: 'bad', text: t.status.sees(firstTarget)}
                      : readings.length
                        ? {text: t.status.clear}
                        : {text: t.status.notRead},
            figs: [
                {
                    label: t.figs.pathsThrough,
                    value: paths.length ? `${through}/${paths.length}` : null,
                    tone: paths.length ? ratioTone(through, paths.length) : undefined,
                },
                {label: t.figs.watches, value: node.watches.length},
                agoFig(t.figs.reading, m?.reading_at),
                msFig(t.figs.ownNetwork, m?.direct_ms),
            ],
            sections: keep(
                readings.length > 0 && {
                    title: t.sections.reaches,
                    count: readings.length,
                    body: (
                        <div className='k-rows'>
                            {readings.map(([key, r]) => {
                                const [target = key] = key.split('@')
                                const isRelay = topology.relays.some((x) => x.name === target)
                                const failing = Object.entries(r.paths ?? {})
                                    .filter(([, ok]) => !ok)
                                    .map(([p]) => p)
                                const bad = [...failing, ...(r.blocked_by ? [r.blocked_by] : [])]
                                const path = slowest(r)
                                return row({
                                    id: `${isRelay ? 'relay' : 'server'}:${target}`,
                                    icon: isRelay ? RadioTower : Server,
                                    title: key.replace('@', ' · '),
                                    meta: (
                                        <Latencies
                                            reading={r}
                                            canary={node.name}
                                            target={key}
                                        />
                                    ),
                                    end: bad.length ? (
                                        <StatusText
                                            tone='bad'
                                            icon
                                        >
                                            {bad.join(' · ')}
                                        </StatusText>
                                    ) : undefined,
                                    action: path && (
                                        <Button
                                            variant='ghost'
                                            size='sm'
                                            className='li-break'
                                            aria-label={en.machines.latency.breakDownOf(key.replace('@', ' · '))}
                                            onClick={() => ctx.onBreak({canary: node.name, target: key, path})}
                                        >
                                            {en.machines.latency.breakDown}
                                        </Button>
                                    ),
                                })
                            })}
                        </div>
                    ),
                },
                cause?.blocked_by && {
                    body: (
                        <div className='tp-sec__body pt-0'>
                            <p className='k-t-meta'>
                                {t.blockedBy[cause.blocked_by]?.(firstTarget ?? '') ?? cause.blocked_by}{' '}
                                {throughNames(cause) && t.stillThrough(throughNames(cause))}
                            </p>
                        </div>
                    ),
                },
            ),
            foot: open(node.name),
        }
    }

    if (node.kind === 'exit') {
        const s = node.servers[0]
        if (!s?.exit) return {status: {text: ''}, figs: [], sections: []}
        const f = facts(s)
        const who = owner(s)
        const names = node.servers.map((x) => x.name)
        return {
            status: {
                text: en.exit.leaves(
                    names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? ''),
                ),
            },
            figs: [exitFig(s), {label: en.exit.servers, value: node.servers.length}],
            sections: keep(
                {
                    title: en.exit.whatSitesSee,
                    meta: exitMeta(s),
                    action: <CleanIpLink exit={s.exit} />,
                    body: (
                        <div className='tp-sec__body'>
                            {(who.name || who.hostname) && (
                                <span className='k-t-meta'>{[who.name, who.hostname].filter(Boolean).join(' · ')}</span>
                            )}
                            {(f.looks || f.origin || f.network) && (
                                <dl className='k-kv'>
                                    {f.looks && (
                                        <>
                                            <dt>
                                                <Tip content={en.exit.looksTip}>{en.exit.looks}</Tip>
                                            </dt>
                                            <dd className={f.looksWarn ? 'ex-warn' : undefined}>{f.looks}</dd>
                                        </>
                                    )}
                                    {f.origin && (
                                        <>
                                            <dt>
                                                <Tip content={en.exit.originTip}>{en.exit.origin}</Tip>
                                            </dt>
                                            <dd>{f.origin}</dd>
                                        </>
                                    )}
                                    {f.network && (
                                        <>
                                            <dt>
                                                <Tip content={en.exit.networkTip}>{en.exit.network}</Tip>
                                            </dt>
                                            <dd>{f.network}</dd>
                                        </>
                                    )}
                                </dl>
                            )}
                            <SeenAs
                                server={s}
                                compact
                            />
                            <Abuse
                                server={s}
                                compact
                            />
                            {!s.exit_check && !s.exit_ipapi && <NoKeys compact />}
                        </div>
                    ),
                },
                {
                    title: en.exit.linesInto,
                    count: node.servers.length,
                    body: (
                        <div className='k-rows'>
                            {node.servers.map((x) => {
                                const line = exitLine(x)
                                const u = line ? x.upstreams?.[line] : undefined
                                return row({
                                    id: `server:${x.name}`,
                                    icon: Server,
                                    title: x.name,
                                    meta: line && u ? en.exit.lineMeta(line, u.alive) : undefined,
                                    end: u?.alive && u.delay_ms != null ? <Ms ms={u.delay_ms} /> : null,
                                })
                            })}
                        </div>
                    ),
                },
            ),
            foot: node.servers.length === 1 ? open(s.name) : undefined,
        }
    }

    const u = node.upstream
    return {
        status: u.alive ? {text: t.status.upstreamUp} : {tone: 'bad', text: t.status.upstreamDown},
        figs: [
            {...msFig(t.figs.delay, u.alive ? u.delay_ms : null), tip: en.kit.upstreamDelay},
            {label: t.figs.server, value: node.server},
        ],
        sections: keep(
            node.aside && {
                body: (
                    <div className='tp-sec__body'>
                        <p className='k-t-meta'>{en.exit.noExitLine}</p>
                    </div>
                ),
            },
        ),
        foot: open(node.server),
    }
}

/** The paths a reading got through, by name: "xhttp and hy2". */
function throughNames(r: Schemas['Reading']): string {
    const names = Object.entries(r.paths ?? {})
        .filter(([, ok]) => ok)
        .map(([p]) => p)
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
}

/** What a reading got through, each with its latency: amber past its slow line, which says so in its tip. */
function Latencies({reading, canary, target}: {reading: Schemas['Reading']; canary: string; target: string}) {
    const slow = useSlow()(canary, target)
    const parts = Object.entries(reading.paths ?? {})
        .filter(([, ok]) => ok)
        .map(([p]) => [p, reading.latency_ms?.[p]] as const)
    if (!parts.length) return null
    return (
        <>
            {parts.map(([p, ms], i) => (
                <span key={p}>
                    {i > 0 && ' · '}
                    {ms == null ? (
                        p
                    ) : ms > slow ? (
                        <Tip
                            content={en.kit.slow(Math.round(ms), slow)}
                            className='k-status--warn'
                        >
                            {p} {t.ms(Math.round(ms))}
                        </Tip>
                    ) : (
                        `${p} ${t.ms(Math.round(ms))}`
                    )}
                </span>
            ))}
        </>
    )
}
