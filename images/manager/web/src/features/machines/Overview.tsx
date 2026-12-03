import {
    cn,
    InfoTip,
    Meter,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    ToggleGroup,
    ToggleGroupItem,
} from '@morze/ui'
import {Link} from '@tanstack/react-router'
import {useState, type ReactNode} from 'react'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {KeyValue, KeyValueList} from '@/shared/ui/KeyValue'
import {MetricCard} from '@/shared/ui/MetricCard'
import {Dot, StatusText, type StatusTone} from '@/shared/ui/status'

import type {Machine, Reading} from './api'
import {byPath} from './history'

const t = en.machines
const o = t.overview

/** A relay link's state as a tone: live, down or refused, starting. */
const LINK: Record<string, StatusTone> = {live: 'ok', down: 'bad', refused: 'bad', starting: 'info'}
export const linkState = (state: string) => (
    <StatusText tone={LINK[state] ?? 'idle'}>{en.topology.states[state] ?? state}</StatusText>
)

export function MachineLink({name}: {name: string}) {
    return (
        <Link
            to='/machines/$name'
            params={{name}}
            className='text-(--mz-primary-text) hover:underline'
        >
            {name}
        </Link>
    )
}

/** A block of the overview: a titled card, its ⓘ, and what sits at its right. */
export function Panel({
    title,
    info,
    aside,
    className,
    children,
}: {
    title: string
    info?: ReactNode
    aside?: ReactNode
    className?: string
    children: ReactNode
}) {
    return (
        <section
            aria-label={title}
            className={cn(
                'flex min-w-0 flex-col gap-3 rounded-(--mz-radius-lg) border border-(--mz-border) bg-(--mz-surface) p-4',
                className,
            )}
        >
            <div className='flex min-h-6 flex-wrap items-center gap-2'>
                <h2 className='text-sm font-semibold'>{title}</h2>
                {info && (
                    <InfoTip
                        size='sm'
                        about={title}
                    >
                        {info}
                    </InfoTip>
                )}
                {aside && <div className='ml-auto text-xs text-(--mz-text-dim)'>{aside}</div>}
            </div>
            {children}
        </section>
    )
}

const Quiet = ({children}: {children: ReactNode}) => <p className='text-sm text-(--mz-text-dim)'>{children}</p>

/** The overview's two columns: the wide one, and its side, each stacked on its own so neither leaves gaps. */
function Columns({waiting, main, side}: {waiting?: boolean; main: ReactNode; side: ReactNode}) {
    return (
        <div className='flex flex-col gap-4'>
            {waiting && <Quiet>{o.waiting}</Quiet>}
            <div className='grid items-start gap-4 lg:grid-cols-3'>
                <div className='flex min-w-0 flex-col gap-4 lg:col-span-2'>{main}</div>
                <div className='flex min-w-0 flex-col gap-4'>{side}</div>
            </div>
        </div>
    )
}
const mono = (text?: string | null) => (text ? <span className='font-mono text-xs'>{text}</span> : null)
const yesNo = (v?: boolean | null) => (v == null ? null : v ? t.yes : t.no)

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

/** A path in one reading, as the matrix and the cards show it: through with its time, blocked, frozen, or unread. */
export type Cell = {state: 'through' | 'blocked' | 'frozen' | 'none'; ms?: number; note?: string}

export function cell(r: Reading, path: string): Cell {
    const ok = r.paths?.[path]
    const ms = r.latency_ms?.[path]
    const stalled = r.stalled?.[path]
    if (stalled != null) return {state: 'frozen', ms, note: t.stalled(stalled)}
    if (r.stalled_up?.includes(path)) return {state: 'frozen', ms, note: t.stalledUp}
    if (ok == null) return {state: 'none'}
    return ok ? {state: 'through', ms} : {state: 'blocked'}
}

const CELL_TONE: Record<Cell['state'], StatusTone> = {through: 'ok', blocked: 'bad', frozen: 'warn', none: 'idle'}

/** Every path any of the readings tried, in the order devices try them. */
export const pathsOf = (readings: Reading[]) =>
    [...new Set(readings.flatMap((r) => Object.keys(r.paths ?? {})))].sort(byPath)

// --- A server ----------------------------------------------------------------------------------------------------

export function ServerOverview({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const s = m.server
    if (!s) return null
    const upstreams = Object.entries(s.upstreams ?? {})
    const relays = all.flatMap((r) => {
        const link = r.relay?.links.find((l) => l.group === s.group)
        return link ? [{name: r.name, link}] : []
    })
    return (
        <Columns
            waiting={!s.facts}
            main={
                <>
                    <Panel
                        title={o.upstreams}
                        info={o.upstreamsInfo}
                    >
                        {upstreams.length ? (
                            <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
                                {upstreams.map(([tag, u]) => (
                                    <MetricCard
                                        key={tag}
                                        title={tag}
                                        tone={u.alive ? undefined : 'bad'}
                                        value={u.alive ? (u.delay_ms ?? o.up) : t.down}
                                        unit={u.alive && u.delay_ms != null ? 'ms' : undefined}
                                    />
                                ))}
                            </div>
                        ) : (
                            <Quiet>{t.none}</Quiet>
                        )}
                    </Panel>
                    <PathsNow
                        machine={m}
                        all={all}
                    />
                </>
            }
            side={
                <>
                    <Exit machine={m} />
                    <RelaysTo
                        relays={relays}
                        domain={s.domain}
                    />
                </>
            }
        />
    )
}

function RelaysTo({
    relays,
    domain,
}: {
    relays: {name: string; link: NonNullable<Machine['relay']>['links'][number]}[]
    domain?: string | null
}) {
    return (
        <Panel
            title={o.relays}
            aside={relays.length ? o.legToIt : undefined}
        >
            {relays.length ? (
                <ul className='flex flex-col gap-2 text-sm'>
                    {relays.map(({name, link}) => {
                        const ms = domain ? link.ms?.[domain] : undefined
                        return (
                            <li
                                key={name}
                                className='grid grid-cols-[1fr_auto_auto] items-center gap-3'
                            >
                                <span className='flex min-w-0 items-center gap-2'>
                                    <Dot tone={LINK[link.state] ?? 'idle'} />
                                    <MachineLink name={name} />
                                    <span className='sr-only'>{en.topology.states[link.state] ?? link.state}</span>
                                </span>
                                <span className='text-xs text-(--mz-text-dim)'>
                                    {link.devices != null ? en.topology.devices(link.devices) : ''}
                                </span>
                                <span className='text-xs tabular-nums'>{ms != null ? t.ms(ms) : t.none}</span>
                            </li>
                        )
                    })}
                </ul>
            ) : (
                <Quiet>{t.none}</Quiet>
            )}
        </Panel>
    )
}

/** The proxycheck.io risk bands: to 25 low, to 50 middling, above it high. */
const riskTone = (risk: number) => (risk <= 25 ? 'success' : risk <= 50 ? 'warning' : 'danger')

function Exit({machine: m}: {machine: Machine}) {
    const s = m.server
    const score = s?.exit_score
    const flags = (['proxy', 'vpn', 'hosting'] as const).filter((k) => score?.[k] != null)
    const listed = flags.filter((k) => score?.[k]).map((k) => o.flags[k])
    return (
        <Panel
            title={o.exit}
            info={o.exitInfo}
        >
            <span className='font-mono text-base'>{s?.exit ?? t.none}</span>
            {score?.risk != null && (
                <div className='flex flex-col gap-1.5'>
                    <span className='flex justify-between text-xs'>
                        <span className='text-(--mz-text-dim)'>{o.risk}</span>
                        <span className='tabular-nums'>{o.riskOf(score.risk)}</span>
                    </span>
                    <Meter
                        value={score.risk}
                        max={100}
                        tone={riskTone(score.risk)}
                        aria-label={o.risk}
                    />
                </div>
            )}
            <KeyValueList>
                {score?.type && <KeyValue label={o.network}>{score.type}</KeyValue>}
                {flags.length > 0 && (
                    <KeyValue label={o.listed}>{listed.length ? listed.join(', ') : o.unlisted}</KeyValue>
                )}
                <KeyValue label={o.serves}>{s?.serves?.join(' · ')}</KeyValue>
            </KeyValueList>
        </Panel>
    )
}

/** A server's or relay's paths, now, as one canary read them; a picker where two or more watch it. */
function PathsNow({machine: m, all, className}: {machine: Machine; all: Machine[]; className?: string}) {
    const readings = readingsOf(m, all)
    const canaries = [...new Set(readings.map((r) => r.canary))]
    const [picked, setPicked] = useState<string | null>(null)
    const canary = picked && canaries.includes(picked) ? picked : canaries[0]
    const shown = readings.filter((r) => r.canary === canary)
    const off = Object.entries(m.paths ?? {}).filter(([, state]) => state !== 'ok')
    return (
        <Panel
            title={o.pathsNow}
            info={o.pathsInfo}
            className={className}
            aside={
                canaries.length > 1 && canary ? (
                    <ToggleGroup
                        type='single'
                        appearance='segmented'
                        size='sm'
                        aria-label={t.history.canary}
                        value={canary}
                        onValueChange={(v) => v && setPicked(v)}
                    >
                        {canaries.map((c) => (
                            <ToggleGroupItem
                                key={c}
                                value={c}
                            >
                                {c}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                ) : canary ? (
                    <MachineLink name={canary} />
                ) : undefined
            }
        >
            {(m.burnt || off.length > 0) && (
                <p className='text-sm text-(--mz-danger-text)'>
                    {m.burnt ? t.burnt : o.takenOff(off.map(([path, state]) => `${path} ${state}`).join(', '))}
                </p>
            )}
            {!shown.length ? (
                <Quiet>{(m.watched_by ?? []).length ? t.noReading : t.noPaths}</Quiet>
            ) : (
                shown.map(({target, reading: r}) => (
                    <div
                        key={target}
                        className='flex flex-col gap-2'
                    >
                        {shown.length > 1 && <span className='text-xs text-(--mz-text-dim)'>{target}</span>}
                        <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
                            {pathsOf([r]).map((p) => {
                                const c = cell(r, p)
                                return (
                                    <MetricCard
                                        key={p}
                                        title={p}
                                        tone={c.state === 'blocked' ? 'bad' : c.state === 'frozen' ? 'warn' : undefined}
                                        value={
                                            c.ms ??
                                            (c.state === 'blocked'
                                                ? t.blocked
                                                : c.state === 'none'
                                                  ? en.common.none
                                                  : t.through)
                                        }
                                        unit={c.ms != null ? 'ms' : undefined}
                                        foot={c.note}
                                    />
                                )
                            })}
                        </div>
                    </div>
                ))
            )}
        </Panel>
    )
}

// --- A relay -----------------------------------------------------------------------------------------------------

export function RelayOverview({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const r = m.relay
    if (!r) return null
    const settings = m.settings.kind === 'relay' ? m.settings : null
    const standby = r.standby === true ? t.yes : Array.isArray(r.standby) ? r.standby.join(', ') : t.no
    return (
        <Columns
            waiting={!r.facts}
            main={
                <>
                    <Panel title={o.groups}>
                        {r.links.length ? (
                            <div className='grid gap-3 sm:grid-cols-2'>
                                {r.links.map((l) => {
                                    const servers = Object.entries(l.servers ?? {})
                                    return (
                                        <article
                                            key={l.group}
                                            aria-label={l.group}
                                            className='flex flex-col gap-2 rounded-(--mz-radius) border border-(--mz-border) p-3 text-sm'
                                        >
                                            <div className='flex items-center justify-between gap-2'>
                                                <span className='font-medium'>{l.group}</span>
                                                <span className='text-xs'>{linkState(l.state)}</span>
                                            </div>
                                            {servers.length > 0 && (
                                                <span className='text-xs text-(--mz-text-dim)'>
                                                    {t.servers(servers.filter(([, ok]) => ok).length, servers.length)}
                                                </span>
                                            )}
                                            {servers.length > 0 && (
                                                <ul className='flex flex-col gap-1'>
                                                    {servers.map(([host, ok]) => (
                                                        <li
                                                            key={host}
                                                            className='flex items-center justify-between gap-2'
                                                        >
                                                            <span className='flex min-w-0 items-center gap-2'>
                                                                <Dot tone={ok ? 'ok' : 'bad'} />
                                                                <span className='truncate font-mono text-xs'>
                                                                    {host}
                                                                </span>
                                                            </span>
                                                            <span className='text-xs tabular-nums'>
                                                                {l.ms?.[host] != null
                                                                    ? t.ms(l.ms[host])
                                                                    : ok
                                                                      ? t.none
                                                                      : t.down}
                                                            </span>
                                                        </li>
                                                    ))}
                                                </ul>
                                            )}
                                            {l.devices != null && (
                                                <span className='text-xs text-(--mz-text-dim)'>
                                                    {l.list_age != null
                                                        ? t.listed(l.devices, l.list_age)
                                                        : en.topology.devices(l.devices)}
                                                </span>
                                            )}
                                        </article>
                                    )
                                })}
                            </div>
                        ) : (
                            <Quiet>{t.none}</Quiet>
                        )}
                    </Panel>
                    <PathsNow
                        machine={m}
                        all={all}
                    />
                </>
            }
            side={
                <>
                    <Panel title={o.entry}>
                        <span className='font-mono text-base'>{r.entry_host ?? t.none}</span>
                        <KeyValueList>
                            <KeyValue label={o.site}>{mono(r.site)}</KeyValue>
                            <KeyValue label={o.entries}>{r.entries?.join(' · ')}</KeyValue>
                            {m.link_name && <KeyValue label={en.machine.linkName}>{m.link_name}</KeyValue>}
                            <KeyValue label={o.traffic}>
                                {m.traffic && t.counted(m.traffic.devices, ago(m.traffic.at))}
                            </KeyValue>
                            <KeyValue label={o.addresses}>
                                {m.addresses && t.countedAt(m.addresses.devices, ago(m.addresses.at))}
                            </KeyValue>
                        </KeyValueList>
                    </Panel>
                    <Panel title={o.role}>
                        <KeyValueList>
                            <KeyValue label={o.spare}>{yesNo(r.spare)}</KeyValue>
                            <KeyValue label={o.standby}>{standby}</KeyValue>
                            {r.standing_in_for && (
                                <KeyValue label={o.standsIn}>
                                    {[r.standing_in_for, ...(r.standing_in_pools ?? [])].join(' · ')}
                                </KeyValue>
                            )}
                            {r.cdn_only && <KeyValue label={o.cdnOnly}>{t.yes}</KeyValue>}
                            <KeyValue label={o.via}>
                                {r.via.length > 0 ? (
                                    <span className='flex flex-wrap items-center gap-x-2'>
                                        {r.via.map((v) => (
                                            <MachineLink
                                                key={v}
                                                name={v}
                                            />
                                        ))}
                                        <span className='text-xs text-(--mz-text-dim)'>{r.via_link}</span>
                                    </span>
                                ) : (
                                    (settings?.server_link ?? 'xhttp-reality')
                                )}
                            </KeyValue>
                            <KeyValue label={o.off}>{r.off?.join(', ')}</KeyValue>
                            <KeyValue label={o.split}>{yesNo(settings?.split)}</KeyValue>
                            <KeyValue label={o.syncTunnel}>{yesNo(settings?.sync_tunnel)}</KeyValue>
                            <KeyValue label={o.watchedBy}>
                                <Names names={m.watched_by ?? []} />
                            </KeyValue>
                        </KeyValueList>
                    </Panel>
                </>
            }
        />
    )
}

function Names({names}: {names: string[]}) {
    if (!names.length) return null
    return (
        <span className='flex flex-wrap gap-x-2'>
            {names.map((n) => (
                <MachineLink
                    key={n}
                    name={n}
                />
            ))}
        </span>
    )
}

// --- A canary ----------------------------------------------------------------------------------------------------

export function CanaryOverview({machine: m}: {machine: Machine}) {
    const readings = Object.entries(m.readings ?? {})
    const paths = pathsOf(readings.map(([, r]) => r))
    const blocked = readings.filter(([, r]) => r.blocked_by)
    const cdns = readings.flatMap(([target, r]) =>
        Object.entries(r.cdn ?? {}).map(([name, ok]) => ({target, name, ok, why: r.cdn_why?.[name]})),
    )
    return (
        <div className='grid items-start gap-4 lg:grid-cols-3'>
            <div className='flex min-w-0 flex-col gap-4 lg:col-span-2'>
                <Panel
                    title={o.reaches}
                    aside={m.reading_at ? o.readingAt(ago(m.reading_at)) : undefined}
                >
                    {readings.length ? (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>{o.target}</TableHead>
                                    {paths.map((p) => (
                                        <TableHead
                                            key={p}
                                            className='font-mono text-xs'
                                        >
                                            {p}
                                        </TableHead>
                                    ))}
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {readings.map(([target, r]) => (
                                    <TableRow key={target}>
                                        {/* A row's header, in a body cell's face: the kit's TableHead is a column's. */}
                                        <th
                                            scope='row'
                                            className='mz-table__td text-left font-mono text-xs font-medium'
                                        >
                                            {target}
                                        </th>
                                        {paths.map((p) => {
                                            const c = cell(r, p)
                                            return (
                                                <TableCell
                                                    key={p}
                                                    className='text-xs whitespace-nowrap'
                                                >
                                                    {c.state === 'none' ? (
                                                        <span className='text-(--mz-text-muted)'>{t.none}</span>
                                                    ) : (
                                                        <StatusText
                                                            tone={CELL_TONE[c.state]}
                                                            colored={c.state !== 'through'}
                                                        >
                                                            {c.state === 'blocked'
                                                                ? t.blocked
                                                                : c.state === 'frozen'
                                                                  ? c.note
                                                                  : c.ms != null
                                                                    ? t.ms(c.ms)
                                                                    : t.through}
                                                        </StatusText>
                                                    )}
                                                </TableCell>
                                            )
                                        })}
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    ) : (
                        <Quiet>{t.noReading}</Quiet>
                    )}
                </Panel>
                {blocked.length > 0 && (
                    <Panel title={o.why}>
                        <ul className='flex flex-col gap-2 text-sm'>
                            {blocked.map(([target, r]) => (
                                <li
                                    key={target}
                                    className='flex flex-col gap-0.5 rounded-(--mz-radius) border-l-2 border-(--mz-danger) bg-(--mz-well) px-3 py-2'
                                >
                                    <span>
                                        <span className='font-mono text-xs'>{target}</span> ·{' '}
                                        {o.stoppedBy(t.blockedBy[r.blocked_by ?? ''] ?? r.blocked_by ?? '')}
                                    </span>
                                    <span className='text-xs text-(--mz-text-dim)'>
                                        {[
                                            r.reality_split != null && o.splitHelped(r.reality_split),
                                            r.burst != null && o.burstWent(!r.burst),
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}
            </div>
            <div className='flex min-w-0 flex-col gap-4'>
                <Panel
                    title={o.own}
                    aside={
                        m.internet != null && (
                            <StatusText
                                tone={m.internet ? 'ok' : 'bad'}
                                colored={!m.internet}
                            >
                                {m.internet ? t.reached : t.down}
                            </StatusText>
                        )
                    }
                >
                    <span className='flex items-baseline gap-1.5'>
                        <span className='text-lg font-semibold tabular-nums'>{m.direct_ms ?? t.none}</span>
                        {m.direct_ms != null && <span className='text-xs text-(--mz-text-dim)'>{o.direct}</span>}
                    </span>
                </Panel>
                {cdns.length > 0 && (
                    <Panel title={o.cdns}>
                        <ul className='flex flex-col gap-1.5 text-sm'>
                            {cdns.map((c) => (
                                <li
                                    key={`${c.target}/${c.name}`}
                                    className='flex items-center justify-between gap-2'
                                >
                                    <span className='min-w-0 truncate font-mono text-xs'>{c.name}</span>
                                    <StatusText
                                        tone={c.ok ? 'ok' : 'bad'}
                                        colored={!c.ok}
                                    >
                                        {c.ok ? o.reachable : (t.cdnWhy[c.why ?? ''] ?? t.cdnWhy.unreachable)}
                                    </StatusText>
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}
                <Panel title={o.watches}>
                    <Names names={m.watches ?? []} />
                    <KeyValueList>
                        <KeyValue label={o.pools}>
                            {m.settings.kind === 'canary' &&
                                (m.settings.pools?.length ? m.settings.pools.join(', ') : t.everyDevice)}
                        </KeyValue>
                    </KeyValueList>
                </Panel>
            </div>
        </div>
    )
}

// --- Paths: every reading in full --------------------------------------------------------------------------------

/** Every reading in full: a canary's of each target; a server's or relay's, each canary's of it. */
export function PathsTab({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const readings =
        m.kind === 'canary'
            ? Object.entries(m.readings ?? {}).map(([target, reading]) => ({title: target, reading}))
            : readingsOf(m, all).map(({canary, target, reading}) => ({title: `${canary} · ${target}`, reading}))
    if (!readings.length) return <Quiet>{m.kind === 'canary' || m.watched_by?.length ? t.noReading : t.noPaths}</Quiet>
    return (
        <div className='grid items-start gap-4 xl:grid-cols-2'>
            {readings.map(({title, reading}) => (
                <TargetReading
                    key={title}
                    title={title}
                    reading={reading}
                />
            ))}
        </div>
    )
}

/** One reading: what it reached, what stops REALITY, each path through or not, its UDP and IPv6. */
function TargetReading({title, reading: r}: {title: string; reading: Reading}) {
    const paths = pathsOf([r])
    const cdn = Object.entries(r.cdn ?? {})
    const flag = (ok?: boolean) =>
        ok == null ? (
            <span className='text-(--mz-text-muted)'>{t.none}</span>
        ) : (
            <span className={ok ? 'text-(--mz-success-text)' : 'text-(--mz-danger-text)'}>{ok ? t.yes : t.no}</span>
        )
    return (
        <Panel title={title}>
            <KeyValueList>
                <KeyValue label={o.address}>{mono(r.address)}</KeyValue>
                {r.blocked_by && (
                    <KeyValue label={o.realityStopped}>
                        <span className='text-(--mz-danger-text)'>{t.blockedBy[r.blocked_by] ?? r.blocked_by}</span>
                    </KeyValue>
                )}
                <KeyValue label={o.split}>{yesNo(r.reality_split)}</KeyValue>
                <KeyValue label={o.burst}>{r.burst == null ? null : r.burst ? t.blocked : t.through}</KeyValue>
                {cdn.length > 0 && (
                    <KeyValue label={o.cdns}>
                        <span className='flex flex-col gap-1'>
                            {cdn.map(([name, ok]) => (
                                <StatusText
                                    key={name}
                                    tone={ok ? 'ok' : 'bad'}
                                >
                                    <span className='font-mono text-xs'>{name}</span>
                                    {!ok && ` · ${t.cdnWhy[r.cdn_why?.[name] ?? ''] ?? t.cdnWhy.unreachable}`}
                                </StatusText>
                            ))}
                        </span>
                    </KeyValue>
                )}
            </KeyValueList>
            {paths.length ? (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t.pathColumns.path}</TableHead>
                            <TableHead>{t.pathColumns.result}</TableHead>
                            <TableHead numeric>{t.pathColumns.latency}</TableHead>
                            <TableHead>{t.pathColumns.udp}</TableHead>
                            <TableHead>{t.pathColumns.ipv6}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {paths.map((p) => {
                            const c = cell(r, p)
                            const ok = r.paths?.[p]
                            return (
                                <TableRow key={p}>
                                    <TableCell className='font-mono text-xs'>{p}</TableCell>
                                    <TableCell className='text-xs'>
                                        <StatusText
                                            tone={ok ? 'ok' : 'bad'}
                                            colored={!ok}
                                        >
                                            {ok ? t.through : t.blocked}
                                            {c.note && ` · ${c.note}`}
                                        </StatusText>
                                    </TableCell>
                                    <TableCell
                                        numeric
                                        className='text-xs'
                                    >
                                        {c.ms != null ? t.ms(c.ms) : t.none}
                                    </TableCell>
                                    <TableCell className='text-xs'>{flag(r.udp?.[p])}</TableCell>
                                    <TableCell className='text-xs'>{flag(r.ipv6?.[p])}</TableCell>
                                </TableRow>
                            )
                        })}
                    </TableBody>
                </Table>
            ) : (
                <Quiet>{t.noReading}</Quiet>
            )}
        </Panel>
    )
}
