import {cn} from '@morze/ui'
import {Link} from '@tanstack/react-router'
import {
    AppWindow,
    ArrowLeftRight,
    Check,
    ChevronRight,
    Cloud,
    Download,
    ExternalLink,
    Globe,
    Info,
    Plus,
    Trash2,
} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {checkFlags, checkLine, reportUrl} from '@/features/cleanip/api'
import {CdnsCard} from '@/features/cdns/CdnsCard'
import {cdnNamer, pathLabel, useCdnIndex, useCdnName, type EntryTag} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'
import {LINK_TONE} from '@/shared/states'
import {useSlow, type SlowOf} from '@/shared/slow'
import {Button} from '@/shared/ui/Button'
import {Card, CardHeader, Row, RowList, RowLink} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {EmptyState} from '@/shared/ui/EmptyState'
import {KeyValueList} from '@/shared/ui/KeyValueList'
import {LatencyCell} from '@/shared/ui/LatencyCell'
import {KIND_ICON, MachineTag} from '@/shared/ui/MachineTag'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {Tip} from '@/shared/ui/Tip'

import {AcmeParents} from './AcmeParents'
import {AddCover} from './AddCover'
import {appsOf, kindLabel, type Machine, type Reading, type TicketRequest} from './api'
import {agoText, healthOf, waitsFor} from './health'
import {byPath} from './history'
import {LatencyDialog} from './Latency'
import type {At} from './latency'
import {and} from './MachinePage'
import {TicketDialog, useTickets} from './Tickets'

const t = en.machines
const o = t.overview
const x = t.matrix

// --- Readings ----------------------------------------------------------------------------------------------------

/** Each canary's reading of a server or relay, in each group it read it in: `<machine>@<group>`. */
export function readingsOf(m: Machine, all: Machine[]) {
    return all
        .filter((c) => c.kind === 'canary')
        .flatMap((c) =>
            Object.entries(c.readings ?? {})
                .filter(([target]) => target.split('@')[0] === m.name)
                .map(([target, reading]) => ({canary: c.name, target, reading})),
        )
}

/** A path in one reading, as the matrix shows it: through with its time, blocked, frozen, or unread. */
export type Cell = {state: 'through' | 'blocked' | 'frozen' | 'none'; ms?: number; first?: number; note?: string}

export function cell(r: Reading, path: string): Cell {
    const ok = r.paths?.[path]
    const ms = r.latency_ms?.[path]
    const stalled = r.stalled?.[path]
    if (stalled != null) return {state: 'frozen', ms, note: t.stalled(stalled)}
    if (r.stalled_up?.includes(path)) return {state: 'frozen', ms, note: t.stalledUp}
    if (ok == null) return {state: 'none'}
    return ok ? {state: 'through', ms, first: r.first_ms?.[path]} : {state: 'blocked'}
}

/** Every path any of the readings tried, in the order devices try them. */
export const pathsOf = (readings: Reading[]) =>
    [...new Set(readings.flatMap((r) => Object.keys(r.paths ?? {})))].sort(byPath)

/** A cell is off when it failed, froze or went slow. */
const isOff = (c: Cell, slow: number) => c.state === 'blocked' || c.state === 'frozen' || (c.ms ?? 0) > slow

type Line = {canary: string; target: string; reading: Reading}

/** The readings a machine's matrix shows: a canary's own, or every canary's of it. */
const linesOf = (m: Machine, all: Machine[]): Line[] =>
    m.kind === 'canary'
        ? Object.entries(m.readings ?? {}).map(([target, reading]) => ({canary: m.name, target, reading}))
        : readingsOf(m, all)

/** Its matrix's cells off, and of how many, each line against its own slow line: the Paths tab's count and the summaries'. */
function tally(lines: Line[], slow: SlowOf) {
    const paths = pathsOf(lines.map((l) => l.reading))
    let off = 0
    let total = 0
    const what = new Map<string, string>()
    for (const {canary, target, reading} of lines)
        for (const p of paths) {
            const c = cell(reading, p)
            if (c.state === 'none') continue
            total++
            if (!isOff(c, slow(canary, target))) continue
            off++
            what.set(p, c.state === 'blocked' ? x.failed : c.state === 'frozen' ? x.froze : x.slow)
        }
    return {paths, off, total, what: [...what].map(([p, w]) => `${p} ${w}`).join(', ')}
}

export const offCount = (m: Machine, all: Machine[], slow: SlowOf) => tally(linesOf(m, all), slow).off

// --- Small parts ---------------------------------------------------------------------------------------------------

export function MachineLink({name}: {name: string}) {
    return (
        <Link
            to='/machines/$name'
            params={{name}}
            className='k-link'
        >
            {name}
        </Link>
    )
}

const ms = (n: number) => (
    <span>
        <span className='k-row__fig'>{n}</span>
        <span className='k-unit'>ms</span>
    </span>
)

/** The one calm line for its paths, or the rows at fault; who watches it at its foot. */
function PathsSummary({machine: m, all, onPaths}: {machine: Machine; all: Machine[]; onPaths: () => void}) {
    const slow = useSlow()
    const lines = linesOf(m, all)
    const {paths, off, total, what} = tally(lines, slow)
    const groups = [...new Set(lines.map((l) => l.target.split('@')[1] ?? ''))].filter(Boolean)
    const read = Math.max(0, ...lines.map((l) => all.find((c) => c.name === l.canary)?.reading_at ?? 0))
    const watchers = m.watched_by ?? []
    const faulty = lines.filter((l) =>
        pathsOf([l.reading]).some((p) => isOff(cell(l.reading, p), slow(l.canary, l.target))),
    )
    return (
        <Card>
            <div className='mp-summary'>
                <h2 className='k-section-title'>{x.title}</h2>
                <span className='mp-summary__text'>
                    {!lines.length ? (
                        watchers.length ? (
                            t.noReading
                        ) : (
                            t.noPaths
                        )
                    ) : off ? (
                        <>
                            <StatusText
                                tone='warn'
                                icon
                            >
                                {x.off(off, total)}
                            </StatusText>
                            <span>{what}</span>
                        </>
                    ) : (
                        <>
                            <StatusText dot>
                                <strong>{x.allPaths(paths.length)}</strong>
                            </StatusText>
                            {groups.length > 0 && <span>{x.inGroups(and(groups) ?? '')}</span>}
                            {read > 0 && (
                                <>
                                    <span className='k-sep'>·</span>
                                    <span>{x.read(agoText(read))}</span>
                                </>
                            )}
                        </>
                    )}
                </span>
                {lines.length > 0 && (
                    <Button
                        variant='ghost'
                        size='sm'
                        onClick={onPaths}
                    >
                        {x.open}
                        <ChevronRight className='k-icon k-icon--sm' />
                    </Button>
                )}
            </div>
            {faulty.length > 0 && (
                <PathMatrix
                    machine={m}
                    all={all}
                    lines={faulty}
                    bare
                    flat
                />
            )}
            {watchers.length > 0 && (
                <div className='k-card__foot mp-watched'>
                    <span>{o.watchedBy}</span>
                    {watchers.map((w) => (
                        <MachineTag
                            key={w}
                            name={w}
                            kind={all.find((a) => a.name === w)?.kind}
                        />
                    ))}
                </div>
            )}
        </Card>
    )
}

/** The address and the entries or transports on it, once: the address muted with copy, the rest quiet tags. */
function Address({
    title,
    host,
    tags,
    children,
}: {
    title: string
    host?: string | null
    tags: EntryTag[]
    children?: ReactNode
}) {
    if (!host && !tags.length) return null
    return (
        <Card title={title}>
            <div className='mp-entry'>
                {host && (
                    <div className='mp-entry__addr'>
                        <Code value={host} />
                    </div>
                )}
                {tags.length > 0 && (
                    <div
                        className='mp-tags'
                        aria-label={o.entries}
                    >
                        {tags.map(({label, host: behind}) => {
                            const tag = (
                                <Tag
                                    key={label}
                                    tone='ghost'
                                >
                                    {label}
                                </Tag>
                            )
                            return behind ? (
                                <Tip
                                    key={label}
                                    content={behind}
                                >
                                    {tag}
                                </Tip>
                            ) : (
                                tag
                            )
                        })}
                    </div>
                )}
                {children}
            </div>
        </Card>
    )
}

// --- A server ----------------------------------------------------------------------------------------------------

/** An upstream line's kind and place, from its tag: upstream-0 the first, upstream-b1 the next, ipv6-… IPv6. */
function lineOf(tag: string) {
    const v6 = tag.startsWith('ipv6')
    const backup = /-b\d+$/.test(tag)
    return `${v6 ? 'IPv6' : 'IPv4'} · ${backup ? o.lineNext : o.lineFirst}`
}

const UPSTREAM_ORDER = (tag: string) => (tag.startsWith('ipv6') ? 2 : /-b\d+$/.test(tag) ? 1 : 0)

export function ServerOverview({machine: m, all, onPaths}: {machine: Machine; all: Machine[]; onPaths: () => void}) {
    // Its upstreams' delays and the relays' legs: no canary reads them, so the default line.
    const slow = useSlow()()
    const s = m.server
    if (!s) return null
    const upstreams = Object.entries(s.upstreams ?? {}).sort(
        ([a], [b]) => UPSTREAM_ORDER(a) - UPSTREAM_ORDER(b) || a.localeCompare(b),
    )
    const down = upstreams.filter(([, u]) => !u.alive).length
    const relays = all.flatMap((r) => {
        const link = r.relay?.links.find((l) => l.group === s.group)
        return link ? [{name: r.name, link}] : []
    })
    const score = s.exit_score
    const listed = (['proxy', 'vpn', 'hosting'] as const).filter((k) => score?.[k]).map((k) => o.flags[k])
    return (
        <div className='mp-cols'>
            <div className='mp-stack'>
                {!s.facts && <p className='k-quiet'>{o.waiting}</p>}
                {upstreams.length > 0 && (
                    <Card
                        title={o.upstreams}
                        meta={o.upstreamsMeta(upstreams.length, m.facts_at ? agoText(m.facts_at) : null)}
                        actions={
                            down > 0 && (
                                <StatusText
                                    tone='bad'
                                    icon
                                >
                                    {o.upstreamsDown(down, upstreams.length)}
                                </StatusText>
                            )
                        }
                    >
                        <RowList>
                            {upstreams.map(([tag, u]) => (
                                <Row
                                    key={tag}
                                    icon={Globe}
                                    title={tag}
                                    meta={lineOf(tag)}
                                    end={
                                        !u.alive ? (
                                            <StatusText tone='bad'>{t.down}</StatusText>
                                        ) : u.delay_ms == null ? (
                                            o.up
                                        ) : u.delay_ms > slow ? (
                                            <Tip content={en.kit.slow(u.delay_ms, slow)}>
                                                <StatusText
                                                    tone='warn'
                                                    icon
                                                >
                                                    {t.ms(u.delay_ms)}
                                                </StatusText>
                                            </Tip>
                                        ) : (
                                            <Tip content={en.kit.upstreamDelay}>{ms(u.delay_ms)}</Tip>
                                        )
                                    }
                                />
                            ))}
                        </RowList>
                    </Card>
                )}
                <Card
                    title={o.relaysFor(s.group)}
                    meta={relays.length ? o.legToIt : undefined}
                >
                    <RowList>
                        {relays.length ? (
                            relays.map(({name, link}) => {
                                const leg = s.domain ? link.ms?.[s.domain] : undefined
                                return (
                                    <RowLink
                                        key={name}
                                        to='/machines/$name'
                                        params={{name}}
                                        icon={KIND_ICON.relay}
                                        title={name}
                                        meta={link.devices != null ? o.onList(link.devices, s.group) : undefined}
                                        end={
                                            link.state === 'down' || link.state === 'refused' ? (
                                                <LegState
                                                    link={link}
                                                    all={all}
                                                />
                                            ) : leg != null ? (
                                                leg > slow ? (
                                                    <span className='k-cell--slow'>{t.ms(leg)}</span>
                                                ) : (
                                                    ms(leg)
                                                )
                                            ) : undefined
                                        }
                                    />
                                )
                            })
                        ) : (
                            <Row
                                icon={Info}
                                title={<span className='k-dim'>{o.noRelay(s.group, m.name)}</span>}
                            />
                        )}
                    </RowList>
                </Card>
                <PathsSummary
                    machine={m}
                    all={all}
                    onPaths={onPaths}
                />
            </div>
            <div className='mp-stack'>
                <Address
                    title={o.address}
                    host={s.domain}
                    tags={(s.serves ?? []).map((label) => ({label}))}
                />
                <CoverCard
                    machine={m}
                    all={all}
                />
                <CdnsCard refs={s.cdns ?? []} />
                {(s.exit || score) && (
                    <Card
                        title={o.exit}
                        meta={o.exitMeta}
                        actions={
                            s.exit && (
                                <a
                                    className='k-link'
                                    href={reportUrl(s.exit)}
                                    target='_blank'
                                    rel='noreferrer'
                                >
                                    {en.cleanip.report}
                                    <ExternalLink className='k-icon k-icon--sm' />
                                </a>
                            )
                        }
                    >
                        <div className='k-card__body'>
                            <KeyValueList
                                items={[
                                    !!s.exit && {
                                        label: o.address,
                                        value: <span className='k-mono k-muted'>{s.exit}</span>,
                                    },
                                    score?.risk != null && {
                                        label: o.risk,
                                        value: (
                                            <span className={score.risk > 50 ? 'k-status--warn' : undefined}>
                                                <span className='k-t-figure'>{score.risk}</span>{' '}
                                                <span className='k-muted'>{o.riskOf(score.risk)}</span>
                                            </span>
                                        ),
                                    },
                                    listed.length > 0 && {
                                        label: o.listed,
                                        value: <span className='k-status--warn'>{o.listedAs(listed.join(', '))}</span>,
                                    },
                                    !!score?.type && {label: o.network, value: score.type},
                                    !!s.exit_check && {
                                        label: en.cleanip.rowLabel,
                                        value: (
                                            <>
                                                {checkLine(s.exit_check)}
                                                {checkFlags(s.exit_check) && (
                                                    <span className='k-status--warn block'>
                                                        {checkFlags(s.exit_check)}
                                                    </span>
                                                )}
                                            </>
                                        ),
                                    },
                                ]}
                            />
                        </div>
                    </Card>
                )}
            </div>
        </div>
    )
}

/**
 * What a server's or relay's site serves past its own files, as its facts say: a cover app of dotdash-utils', the
 * operator's own, or the bundled page, which every dotdash site without a cover app shares; and the cover apps the
 * manager follows on it, each opening its own page. One installed by hand is offered to take over.
 */
type Product = NonNullable<TicketRequest['product']>

function CoverCard({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const c = o.cover
    const s = m.site
    const apps = appsOf(all, m.name)
    const {make, issued, close} = useTickets()
    const [adding, setAdding] = useState(false)
    const [dropping, setDropping] = useState<Machine | null>(null)
    if (!s && apps.length === 0) return null
    const serving = s?.serves === 'app' ? apps.find((a) => a.product === s.app) : undefined
    // The product's alias, which the service named only where it is one of dotdash-utils' (views.site).
    const free = s?.serves === 'app' && !serving ? (s.app as Product) : null
    // Only in place of the bundled page: an app of the operator's own is never replaced from here.
    const addable = m.joined && s?.serves === 'pages' && apps.length === 0
    // A swap's old app, once the site serves the new one; else the one it serves, alone.
    const left = apps.find((a) => a !== serving && a.joined)
    const swappable = m.joined && serving?.joined && apps.length === 1 ? serving : undefined
    const ticket = (action: 'takeover' | 'install', product: Product) =>
        make.mutate(
            {name: m.name, body: {action, product}, label: en.machine.appOn(product, m.name)},
            {onError: notifyError, onSuccess: () => setAdding(false)},
        )
    const uninstall = (app: Machine) =>
        make.mutate(
            {name: app.name, body: {action: 'uninstall'}, label: en.machine.appOn(kindLabel(app), m.name)},
            {onError: notifyError, onSuccess: () => setDropping(null)},
        )
    const uninstallButton = (app: Machine, ghost?: boolean) => (
        <Button
            size='sm'
            variant={ghost ? 'ghost' : undefined}
            onClick={() => setDropping(app)}
        >
            <Trash2 className='k-icon' />
            {c.uninstall(kindLabel(app))}…
        </Button>
    )
    return (
        <Card
            title={c.title}
            meta={c.meta}
            actions={
                free ? (
                    <Button
                        size='sm'
                        loading={make.isPending}
                        onClick={() => ticket('takeover', free)}
                    >
                        <Download className='k-icon' />
                        {c.takeOver(free)}…
                    </Button>
                ) : left ? (
                    uninstallButton(left)
                ) : addable ? (
                    <Button
                        size='sm'
                        onClick={() => setAdding(true)}
                    >
                        <Plus className='k-icon' />
                        {c.add}…
                    </Button>
                ) : (
                    swappable && (
                        <>
                            {uninstallButton(swappable, true)}
                            <Button
                                size='sm'
                                onClick={() => setAdding(true)}
                            >
                                <ArrowLeftRight className='k-icon' />
                                {c.swap(kindLabel(swappable))}…
                            </Button>
                        </>
                    )
                )
            }
        >
            <RowList>
                {serving && s ? (
                    <AppRow
                        app={serving}
                        meta={<span className='k-mono'>{s.cover}</span>}
                    />
                ) : (
                    s && (
                        <Row
                            icon={AppWindow}
                            title={s.serves === 'app' ? s.app : s.serves === 'own' ? c.own : c.pages}
                            meta={s.serves === 'pages' ? c.pagesLine : <span className='k-mono'>{s.cover}</span>}
                            end={
                                s.serves === 'pages' ? (
                                    <StatusText
                                        tone='warn'
                                        icon
                                    >
                                        {c.noApp}
                                    </StatusText>
                                ) : s.serves === 'app' ? (
                                    <Tip content={c.notFollowedTip}>
                                        <span className='k-muted'>{c.notFollowed}</span>
                                    </Tip>
                                ) : undefined
                            }
                        />
                    )
                )}
                {apps
                    .filter((a) => a !== serving)
                    .map((a) => (
                        <AppRow
                            key={a.name}
                            app={a}
                            meta={c.notServed}
                        />
                    ))}
            </RowList>
            {adding && (
                <AddCover
                    host={m.name}
                    swap={swappable && kindLabel(swappable)}
                    all={all}
                    open
                    onOpenChange={setAdding}
                    onInstall={(product) => ticket('install', product)}
                    pending={make.isPending}
                />
            )}
            <ConfirmDialog
                open={!!dropping}
                onOpenChange={(o) => !o && setDropping(null)}
                title={dropping ? c.uninstallTitle(kindLabel(dropping), m.name) : ''}
                description={dropping ? c.uninstallLine(kindLabel(dropping), m.name, dropping === serving) : ''}
                confirm={en.machine.makeTicket}
                icon={Trash2}
                danger
                onConfirm={() => dropping && uninstall(dropping)}
            />
            <TicketDialog
                issued={issued}
                onClose={close}
            />
        </Card>
    )
}

/** A cover app the manager follows, by its product: its release, then meta; its health at the end, plain when up. */
function AppRow({app, meta}: {app: Machine; meta: ReactNode}) {
    const h = healthOf(app)
    return (
        <RowLink
            to='/machines/$name'
            params={{name: app.name}}
            icon={AppWindow}
            title={kindLabel(app)}
            meta={
                <>
                    {app.release && <>{app.release} · </>}
                    {meta}
                </>
            }
            end={
                h.tone === 'ok' ? (
                    h.word
                ) : (
                    <StatusText
                        tone={h.tone}
                        icon={h.tone !== 'unknown'}
                        dot={h.tone === 'unknown'}
                    >
                        {h.word}
                    </StatusText>
                )
            }
        />
    )
}

/**
 * A relay's leg to a group that doesn't serve it, as the leg's: waits for the group's servers while they are
 * themselves down or updating (waitsFor), muted; else no answer or refused, red, with why in its tooltip.
 */
function LegState({link, all}: {link: {group: string; state: string}; all: Machine[]}) {
    const waits = and(waitsFor(link, all))
    if (waits)
        return (
            <Tip content={o.waitsTip(waits)}>
                <span className='k-muted'>{o.waitsFor(waits)}</span>
            </Tip>
        )
    return (
        <Tip content={o.legTips[link.state]?.(link.group)}>
            <StatusText tone={LINK_TONE[link.state]}>{o.leg[link.state] ?? link.state}</StatusText>
        </Tip>
    )
}

// --- A relay -----------------------------------------------------------------------------------------------------

/** A machine's name by the host a relay's legs name it by: a server's domain, or with via the next relay's entry. */
export const machineAt = (host: string, all: Machine[]) =>
    all.find((m) => m.server?.domain === host || m.relay?.entry_host === host)?.name

export function RelayOverview({machine: m, all, onPaths}: {machine: Machine; all: Machine[]; onPaths: () => void}) {
    const r = m.relay
    if (!r) return null
    const settings = m.settings.kind === 'relay' ? m.settings : null
    const devices = r.links.reduce((n, l) => n + (l.devices ?? 0), 0)
    const cdn = cdnNamer(all)
    const standby =
        r.standby === true
            ? o.standbyAll
            : Array.isArray(r.standby) && r.standby.length
              ? o.standbyIn(and(r.standby) ?? '')
              : null
    const reaches = r.via.length
        ? o.viaRelays(and(r.via) ?? '', r.via_link)
        : settings?.server_link && settings.server_link !== 'xhttp-reality'
          ? o.directOver(settings.server_link)
          : null
    const role = [
        r.spare && {label: o.spare, value: o.spareValue},
        !!standby && {label: o.standby, value: standby},
        !!r.standing_in_for && {
            label: o.standsIn,
            value: [r.standing_in_for, ...(r.standing_in_pools ?? [])].join(' · '),
        },
        !!r.cdn_only && {label: o.cdnOnly, value: o.cdnOnlyValue},
        !!reaches && {label: o.via, value: reaches},
        !!r.off?.length && {label: o.off, value: r.off.map((x) => pathLabel(x, cdn)).join(', ')},
        !!settings?.split && {label: o.split, value: o.splitValue},
        !!settings?.sync_tunnel && {label: o.syncTunnel, value: o.syncTunnelValue},
    ]
    return (
        <div className='mp-cols'>
            <div className='mp-stack'>
                {!r.facts && <p className='k-quiet'>{o.waiting}</p>}
                <Card
                    title={o.groups}
                    meta={r.links.length ? o.groupsMeta(r.links.length, devices) : undefined}
                >
                    {r.links.length ? (
                        <GroupLinks
                            machine={m}
                            all={all}
                        />
                    ) : (
                        <div className='k-card__body k-dim'>{o.noGroups}</div>
                    )}
                </Card>
                <PathsSummary
                    machine={m}
                    all={all}
                    onPaths={onPaths}
                />
            </div>
            <div className='mp-stack'>
                <Address
                    title={o.entry}
                    host={r.entry_host}
                    tags={(r.entries ?? []).map((label) => ({label}))}
                >
                    <KeyValueList
                        className='mt-1'
                        items={[
                            !!r.site &&
                                r.site !== r.entry_host && {
                                    label: o.site,
                                    value: <Code value={r.site} />,
                                },
                            !!m.link_name && m.link_name !== m.name && {label: en.machine.linkName, value: m.link_name},
                            !!m.addresses && {
                                label: o.connected,
                                value: (
                                    <>
                                        {en.topology.devices(m.addresses.devices)}{' '}
                                        <span className='k-muted'>· {agoText(m.addresses.at)}</span>
                                    </>
                                ),
                            },
                        ]}
                    />
                </Address>
                <CoverCard
                    machine={m}
                    all={all}
                />
                <CdnsCard refs={r.cdns ?? []} />
                {role.some(Boolean) && (
                    <Card title={o.role}>
                        <div className='k-card__body'>
                            <KeyValueList items={role} />
                        </div>
                    </Card>
                )}
            </div>
        </div>
    )
}

/** The groups a relay carries as rows: its servers live, its leg, its devices and how old their list is. */
function GroupLinks({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const r = m.relay
    if (!r) return null
    return (
        <table className='mp-table'>
            <thead>
                <tr>
                    <th scope='col'>{o.cols.group}</th>
                    <th scope='col'>{o.cols.live}</th>
                    <th scope='col'>{o.cols.leg}</th>
                    <th scope='col'>{o.cols.devices}</th>
                    <th scope='col'>{o.cols.list}</th>
                </tr>
            </thead>
            <tbody>
                {r.links.map((l) => {
                    const servers = Object.entries(l.servers ?? {})
                    const live = servers.filter(([, ok]) => ok)
                    const host = (live[0] ?? servers[0])?.[0]
                    const names = servers.map(([h]) => machineAt(h, all) ?? h)
                    const leg = host ? l.ms?.[host] : undefined
                    const known = l.state !== 'absent' && l.state !== 'starting'
                    const waits = waitsFor(l, all).length > 0
                    return (
                        <tr key={l.group}>
                            <td>
                                <span className='mp-cellmain'>
                                    <span className='mp-cellmain__title'>{l.group}</span>
                                    <span className='mp-cellmain__meta'>
                                        {names.length ? (
                                            <>
                                                {o.to}{' '}
                                                {names.map((n, i) => (
                                                    <span key={n}>
                                                        {i > 0 && ', '}
                                                        {all.some((a) => a.name === n) ? <MachineLink name={n} /> : n}
                                                    </span>
                                                ))}
                                            </>
                                        ) : (
                                            o.noFacts
                                        )}
                                    </span>
                                </span>
                            </td>
                            <td>
                                {l.state === 'starting' ? (
                                    <StatusText tone='info'>{en.topology.states.starting ?? l.state}</StatusText>
                                ) : !servers.length ? (
                                    <span className='k-muted'>–</span>
                                ) : live.length ? (
                                    t.servers(live.length, servers.length)
                                ) : waits ? (
                                    <LegState
                                        link={l}
                                        all={all}
                                    />
                                ) : (
                                    <StatusText
                                        tone='bad'
                                        icon
                                    >
                                        {t.servers(0, servers.length)}
                                    </StatusText>
                                )}
                            </td>
                            {!known ? (
                                <LatencyCell untested={o.noLeg} />
                            ) : waits ? (
                                <td className='k-muted'>–</td>
                            ) : l.state === 'down' || l.state === 'refused' || (host && !live.length) ? (
                                <LatencyCell failed={o.legTips[l.state]?.(l.group) ?? o.legTips.down?.(l.group)} />
                            ) : leg != null ? (
                                <LatencyCell ms={leg} />
                            ) : (
                                <td className='k-muted'>–</td>
                            )}
                            <td className={l.devices == null ? 'k-muted' : undefined}>{l.devices ?? '–'}</td>
                            <td className='k-dim'>{l.list_age != null ? o.listAge(l.list_age) : '–'}</td>
                        </tr>
                    )
                })}
            </tbody>
        </table>
    )
}

// --- A canary ----------------------------------------------------------------------------------------------------

export function CanaryOverview({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const slow = useSlow()
    const lines = linesOf(m, all)
    const {off, total} = tally(lines, slow)
    const slowOnly = lines.every(({reading}) =>
        pathsOf([reading]).every((p) => {
            const c = cell(reading, p)
            return c.state !== 'blocked' && c.state !== 'frozen'
        }),
    )
    const pools = m.settings.kind === 'canary' ? (m.settings.pools ?? []) : []
    return (
        <div className='mp-stack'>
            <Card
                title={o.reaches}
                meta={o.reachesMeta(lines.length, m.reading_at ? agoText(m.reading_at) : null)}
                actions={
                    total > 0 &&
                    (off ? (
                        <StatusText
                            tone='warn'
                            icon
                        >
                            {slowOnly ? x.slowCount(off) : x.off(off, total)}
                        </StatusText>
                    ) : (
                        <StatusText dot>{x.allThrough(total)}</StatusText>
                    ))
                }
            >
                {lines.length ? (
                    <PathMatrix
                        machine={m}
                        all={all}
                        lines={lines}
                        bare
                        compact
                        extras
                    />
                ) : (
                    <div className='k-card__body k-dim'>{m.internet === false ? o.offline : t.noReading}</div>
                )}
            </Card>
            <div className='mp-cols mp-cols--even'>
                <Cdns lines={lines} />
                <Card
                    title={o.watches}
                    meta={pools.length ? o.speaksFor(and(pools) ?? '') : o.speaksForAll}
                >
                    <div className='mp-watch'>
                        {(m.watches ?? []).map((w) => (
                            <MachineTag
                                key={w}
                                name={w}
                                kind={all.find((a) => a.name === w)?.kind}
                            />
                        ))}
                    </div>
                </Card>
            </div>
        </div>
    )
}

/**
 * acme-dns's: its API and zone as the manager found them at its last round, then what its facts say of it: the zone,
 * the nameserver its NS record names, the address it answers on, its API and whether it holds the manager's token.
 */
export function UtilityOverview({machine: m}: {machine: Machine}) {
    const a = m.acme_dns
    if (!a) return <p className='k-quiet'>{o.acmeWaiting}</p>
    const state = (said?: string | null) =>
        !said ? (
            <span className='k-muted'>{t.none}</span>
        ) : said === 'ok' ? (
            <StatusText dot>{o.answers}</StatusText>
        ) : said === 'skipped' ? (
            <span className='k-muted'>{o.skipped}</span>
        ) : (
            <StatusText
                tone='bad'
                icon
            >
                {said}
            </StatusText>
        )
    return (
        <div className='mp-stack'>
            <div className='mp-cols mp-cols--even'>
                <Card
                    title={o.acmeDns}
                    meta={<Tip content={o.answersTip}>{o.acmeMeta(a.probed_at ? agoText(a.probed_at) : null)}</Tip>}
                >
                    <RowList>
                        <Row
                            icon={Globe}
                            title={o.apiAnswers}
                            meta={a.api}
                            end={state(a.api_state)}
                        />
                        <Row
                            icon={Globe}
                            title={o.zoneAnswers}
                            meta={a.address}
                            end={state(a.zone_state)}
                        />
                    </RowList>
                </Card>
                <Card
                    title={o.zone}
                    meta={a.zone}
                >
                    <div className='k-card__body'>
                        <KeyValueList
                            items={[
                                {label: o.nameserver, value: <Code value={a.nameserver} />},
                                {label: o.token, value: a.token ? o.tokenHeld : o.tokenWaits},
                            ]}
                        />
                    </div>
                </Card>
            </div>
            <AcmeParents />
        </div>
    )
}

/**
 * Each CDN once, by its name, opening its page, its hosts merged over the targets it fronts: reachable from n of n, or
 * where it failed. Its rows are drawn as a relay's CDNs card draws them (cdns/CdnsCard.tsx), its readings at the end.
 */
function Cdns({lines}: {lines: Line[]}) {
    const index = useCdnIndex()
    const cdns = new Map<
        string,
        {
            id: string | null
            name: string
            kind: string | null
            of: Set<string>
            failed: {target: string; why: string}[]
            n: number
        }
    >()
    for (const {target, reading} of lines)
        for (const [host, ok] of Object.entries(reading.cdn ?? {})) {
            const known = index.get(host)
            const key = known?.key ?? host
            const c = cdns.get(key) ?? {
                id: known?.id ?? null,
                name: known?.name ?? host,
                kind: (known && en.cdns.kinds[known.kind]) ?? null,
                of: new Set(),
                failed: [],
                n: 0,
            }
            c.of.add(known?.of ?? (target.split('@')[0] || target))
            c.n++
            if (!ok) c.failed.push({target, why: t.cdnWhy[reading.cdn_why?.[host] ?? ''] ?? 'unreachable'})
            cdns.set(key, c)
        }
    if (!cdns.size) return null
    return (
        <Card title={o.cdns}>
            <RowList>
                {[...cdns].map(([key, c]) => {
                    const meta = [c.kind, o.inFront(and([...c.of]) ?? '')].filter(Boolean).join(' · ')
                    const end = c.failed.length ? (
                        <StatusText
                            tone='bad'
                            icon
                        >
                            {c.failed[0]?.why}
                        </StatusText>
                    ) : (
                        <StatusText
                            tone='ok'
                            dot
                        >
                            {o.reachable}
                        </StatusText>
                    )
                    const endMeta = c.failed.length
                        ? o.at(c.failed.map((f) => f.target.replace('@', ' · ')).join(', '))
                        : o.fromOf(c.n, c.n)
                    // A host no CDN holds yet has no page: the CDNs page, where it can be made one.
                    return c.id ? (
                        <RowLink
                            key={key}
                            to='/cdns/$id'
                            params={{id: c.id}}
                            icon={Cloud}
                            title={c.name}
                            meta={meta}
                            end={end}
                            endMeta={endMeta}
                        />
                    ) : (
                        <RowLink
                            key={key}
                            to='/cdns'
                            icon={Cloud}
                            title={<span className='k-mono k-dim'>{c.name}</span>}
                            meta={meta}
                            end={end}
                            endMeta={endMeta}
                        />
                    )
                })}
            </RowList>
        </Card>
    )
}

// --- Paths: one matrix -------------------------------------------------------------------------------------------

/**
 * A server's or relay's readings in one matrix: rows by canary and group, columns by path. A canary's own are on its
 * Overview, in What it reaches.
 */
export function PathsTab({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const slow = useSlow()
    const lines = linesOf(m, all)
    if (!lines.length)
        return (
            <EmptyState
                icon={KIND_ICON.canary}
                title={m.watched_by?.length ? t.noReading : x.unwatched(m.name)}
            >
                {x.unwatchedText}
            </EmptyState>
        )
    const {off, total} = tally(lines, slow)
    // The address most readings reached it at: a reading that reached it elsewhere says so in its row's tip.
    const common = mostOf(lines.map((l) => l.reading.address).filter((a): a is string => !!a))
    return (
        <section
            className='k-card'
            aria-label={x.title}
        >
            <CardHeader
                title={x.title}
                actions={
                    off ? (
                        <StatusText
                            tone='warn'
                            icon
                        >
                            {x.off(off, total)}
                        </StatusText>
                    ) : (
                        <StatusText dot>{x.allThrough(total)}</StatusText>
                    )
                }
            />
            <PathMatrix
                machine={m}
                all={all}
                lines={lines}
                address={common}
                extras
            />
        </section>
    )
}

const mostOf = (values: string[]) => {
    const n = new Map<string, number>()
    for (const v of values) n.set(v, (n.get(v) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

type Extra = 'burst' | 'udp' | 'ipv6' | 'cdn'
const EXTRAS: Extra[] = ['burst', 'udp', 'ipv6', 'cdn']

/** Whether a reading carries anything for an extra column. */
function has(r: Reading, e: Extra) {
    if (e === 'burst') return r.burst != null
    return Object.keys(r[e] ?? {}).length > 0
}

/**
 * The matrix: a row per reading, a column per path, then (with extras) burst, UDP, IPv6 and the CDN. Plain figures when
 * fine; amber past the slow line, a red dash when failed, a dot when not tested, each with its tip; a row's notes
 * (what stopped REALITY, a different address, a CDN's failure) in its label's tip. No legend, no footnotes.
 */
function PathMatrix({
    machine: m,
    all,
    lines,
    address,
    extras,
    bare,
    compact,
    flat,
}: {
    machine: Machine
    all: Machine[]
    lines: Line[]
    address?: string | null
    extras?: boolean
    /** Inside a card that has its own head. */
    bare?: boolean
    /** A canary's: rows by target, no canary rows. */
    compact?: boolean
    /** A few rows alone: each named by its canary and group, no canary rows. */
    flat?: boolean
}) {
    const [at, setAt] = useState<At | null>(null)
    const paths = pathsOf(lines.map((l) => l.reading))
    const cols = extras ? EXTRAS.filter((e) => lines.some((l) => has(l.reading, e))) : []
    const own = m.kind === 'canary'
    const canaries = [...new Set(lines.map((l) => l.canary))]
    const span = 1 + paths.length + cols.length
    // A server is in one group, and so is a relay carrying one: each canary reads it once, so a row of its own.
    const solo = !own && !compact && !flat && canaries.every((c) => lines.filter((l) => l.canary === c).length === 1)
    const rows = (canary: string) =>
        lines
            .filter((l) => l.canary === canary)
            .map((l) => (
                <MatrixRow
                    key={`${l.canary}/${l.target}`}
                    line={l}
                    paths={paths}
                    cols={cols}
                    machine={m}
                    all={all}
                    address={address}
                    own={own}
                    flat={flat}
                    solo={solo ? (all.find((a) => a.name === l.canary) ?? null) : undefined}
                    onOpen={setAt}
                />
            ))
    return (
        <>
            <table className={cn('k-matrix mp-matrix', bare && 'mt-0')}>
                <thead>
                    <tr>
                        <th scope='col'>{own ? x.target : solo ? x.canary : x.canaryGroup}</th>
                        {paths.map((p) => (
                            <th
                                key={p}
                                scope='col'
                            >
                                {p}
                            </th>
                        ))}
                        {cols.map((c, i) => (
                            <th
                                key={c}
                                scope='col'
                                className={i === 0 ? 'mp-sep' : undefined}
                            >
                                {x.extras[c]}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {own || compact || flat || solo
                        ? canaries.flatMap((c) => rows(c))
                        : canaries.map((c) => (
                              <CanaryRows
                                  key={c}
                                  canary={all.find((a) => a.name === c)}
                                  name={c}
                                  span={span}
                              >
                                  {rows(c)}
                              </CanaryRows>
                          ))}
                </tbody>
            </table>
            {at && (
                <LatencyDialog
                    key={`${at.canary}/${at.target}/${at.path}`}
                    at={at}
                    onClose={() => setAt(null)}
                />
            )}
        </>
    )
}

/** What a canary's line says beside its name: when it read, whom it speaks for, its own network. */
function canaryFacts(canary?: Machine | null): string[] {
    const pools = canary?.settings.kind === 'canary' ? (canary.settings.pools ?? []) : []
    return [
        canary?.reading_at && x.read(agoText(canary.reading_at)),
        pools.length > 0 && o.speaksFor(and(pools) ?? ''),
        canary?.direct_ms != null && x.direct(canary.direct_ms),
    ].filter((f): f is string => !!f)
}

/** A canary's line over its rows: when it read, whom it speaks for, its own network. */
function CanaryRows({
    canary,
    name,
    span,
    children,
}: {
    canary?: Machine
    name: string
    span: number
    children: ReactNode
}) {
    const facts = canaryFacts(canary)
    return (
        <>
            <tr className='mp-matrix__group'>
                <td colSpan={span}>
                    <span className='inline-flex items-center gap-2'>
                        <Link
                            to='/machines/$name'
                            params={{name}}
                            className='k-mlink'
                        >
                            {name}
                        </Link>
                        {facts.join(' · ')}
                    </span>
                </td>
            </tr>
            {children}
        </>
    )
}

function MatrixRow({
    line: {canary, target, reading: r},
    paths,
    cols,
    machine: m,
    all,
    address,
    own,
    flat,
    solo,
    onOpen,
}: {
    line: Line
    paths: string[]
    cols: Extra[]
    machine: Machine
    all: Machine[]
    address?: string | null
    own: boolean
    flat?: boolean
    /** One row per canary: the row is the canary's, named by it, its facts beside it (null: no such canary here). */
    solo?: Machine | null
    /** A latency's cell opens where its time goes. */
    onOpen: (at: At) => void
}) {
    const [name = target, group = ''] = target.split('@')
    const of = own ? all.find((a) => a.name === name) : m
    const Icon = KIND_ICON[of?.kind ?? ''] ?? Globe
    const notes = [
        r.blocked_by && o.stoppedBy(t.blockedBy[r.blocked_by] ?? r.blocked_by),
        address && r.address && r.address !== address && x.otherAddress(r.address),
    ].filter((n): n is string => !!n)
    const label = own ? (
        <span className='mp-matrix__target'>
            <Icon className='k-icon' />
            {of ? (
                <Link
                    to='/machines/$name'
                    params={{name}}
                >
                    {name}
                </Link>
            ) : (
                name
            )}
            <span className='k-muted'>· {group}</span>
        </span>
    ) : solo !== undefined ? (
        <span className='mp-matrix__canary inline-flex items-center gap-2 font-normal'>
            <Link
                to='/machines/$name'
                params={{name: canary}}
                className='k-mlink'
            >
                {canary}
            </Link>
            <span className='k-muted'>{canaryFacts(solo).join(' · ')}</span>
        </span>
    ) : flat ? (
        // A server is in one group: its page names the canary alone.
        m.kind === 'server' ? (
            canary
        ) : (
            `${canary} · ${group}`
        )
    ) : (
        group
    )
    const fail = (p: string) => {
        const state = of?.paths?.[p]
        return state === 'off'
            ? x.failedOff(p, group)
            : state && state !== 'ok'
              ? x.failedTimes(p, state)
              : x.failedOnce(p)
    }
    return (
        <tr>
            <th
                scope='row'
                className='k-matrix__row is-left'
            >
                {notes.length ? (
                    <Tip
                        content={
                            <span className='flex flex-col gap-1'>
                                {notes.map((n) => (
                                    <span key={n}>{n}</span>
                                ))}
                            </span>
                        }
                    >
                        {label}
                    </Tip>
                ) : (
                    label
                )}
            </th>
            {paths.map((p) => {
                const c = cell(r, p)
                if (c.state === 'blocked')
                    return (
                        <LatencyCell
                            key={p}
                            failed={fail(p)}
                        />
                    )
                if (c.state === 'none')
                    return (
                        <LatencyCell
                            key={p}
                            untested={x.untested(p, canary)}
                        />
                    )
                if (c.state === 'frozen')
                    return (
                        <td
                            key={p}
                            className='k-cell--slow'
                        >
                            <Tip content={c.note}>{x.frozen}</Tip>
                        </td>
                    )
                if (c.ms == null)
                    return (
                        <td
                            key={p}
                            className='mp-ok'
                        >
                            <Check
                                className='k-icon'
                                aria-label={t.through}
                            />
                        </td>
                    )
                return (
                    <LatencyCell
                        key={p}
                        ms={c.ms}
                        first={c.first}
                        canary={canary}
                        target={target}
                        onOpen={() => onOpen({canary, target, path: p})}
                        label={en.machines.latency.cell(target.replace('@', ' · '), p, Math.round(c.ms))}
                    />
                )
            })}
            {cols.map((e, i) => (
                <ExtraCell
                    key={e}
                    extra={e}
                    reading={r}
                    canary={canary}
                    sep={i === 0}
                />
            ))}
        </tr>
    )
}

/** Burst, UDP, IPv6 or the CDN for one reading: a muted check through, a red dash failed, a dot not tested. */
function ExtraCell({
    extra: e,
    reading: r,
    canary,
    sep,
}: {
    extra: Extra
    reading: Reading
    canary: string
    sep: boolean
}) {
    const cls = sep ? 'mp-sep' : undefined
    const cdn = useCdnName()
    const check = (tip?: string) => (
        <td className={cn('mp-ok', cls)}>
            {tip ? (
                <Tip content={tip}>
                    <Check
                        className='k-icon'
                        aria-label={tip}
                    />
                </Tip>
            ) : (
                <Check
                    className='k-icon'
                    aria-label={x.extras[e]}
                />
            )}
        </td>
    )
    if (!has(r, e))
        return (
            <LatencyCell
                className={cls}
                untested={e === 'ipv6' ? x.noIpv6(canary) : x.notTested}
            />
        )
    if (e === 'burst')
        return r.burst ? (
            <LatencyCell
                className={cls}
                failed={x.burstBlocked}
            />
        ) : (
            check()
        )
    const entries = Object.entries(r[e] ?? {})
    const through = entries.filter(([, ok]) => ok).map(([k]) => k)
    if (e === 'cdn') {
        const failed = entries.filter(([, ok]) => !ok)
        return failed.length ? (
            <LatencyCell
                className={cls}
                failed={failed
                    .map(([host]) => `${cdn(host)}: ${t.cdnWhy[r.cdn_why?.[host] ?? ''] ?? t.cdnWhy.unreachable}`)
                    .join(' · ')}
            />
        ) : (
            check(o.cdnThrough([...new Set(entries.map(([host]) => cdn(host)))].join(', ')))
        )
    }
    if (!through.length)
        return (
            <LatencyCell
                className={cls}
                failed={x.noneThrough(x.extras[e])}
            />
        )
    return check(through.length < entries.length ? x.onlyThrough(x.extras[e], through.join(', ')) : undefined)
}
