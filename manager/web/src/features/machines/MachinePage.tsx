import {
    Alert,
    AlertDescription,
    AlertTitle,
    Badge,
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    PageHeader,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@morze/ui'
import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {ArrowRight, ChevronLeft} from 'lucide-react'
import type {ReactNode} from 'react'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'

import {machineQuery, machinesQuery, type Machine, type Reading} from './api'
import {CertDays, Chips, DocumentStatus, Fields, Hint, linkTone, PathChips, Row, StatusDot, TEXT} from './badges'
import {healthWord, pollsEvery} from './health'
import {MachineHistory} from './History'
import {SettingsCard} from './MachineEdit'
import {MachineActions} from './Tickets'

const t = en.machines
const f = t.fields

const when = (at?: number | null) => (at ? ago(at) : null)
const mono = (text?: string | null) => (text ? <span className='font-mono text-xs'>{text}</span> : null)

function Section({title, children, wide}: {title: string; children: ReactNode; wide?: boolean}) {
    return (
        <Card className={wide ? 'lg:col-span-2' : undefined}>
            <CardHeader>
                <CardTitle
                    role='heading'
                    aria-level={2}
                >
                    {title}
                </CardTitle>
            </CardHeader>
            <CardContent className='flex flex-col gap-4'>{children}</CardContent>
        </Card>
    )
}

function MachineLink({name}: {name: string}) {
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

export function MachinePage({name}: {name: string}) {
    const m = useSuspenseQuery(machineQuery(name)).data
    const all = useQuery(machinesQuery).data ?? []
    return (
        <div className='flex flex-col gap-6'>
            <Link
                to='/machines'
                className='flex w-fit items-center gap-1 text-sm text-(--mz-text-dim) hover:text-(--mz-text)'
            >
                <ChevronLeft className='size-4' />
                {t.back}
            </Link>
            <PageHeader
                as='h1'
                title={
                    <span className='flex items-center gap-3'>
                        <StatusDot machine={m} />
                        {m.name}
                    </span>
                }
                meta={
                    <>
                        <Badge variant='soft'>{en.forms.kinds[m.kind] ?? m.kind}</Badge>
                        {m.groups.map((g) => (
                            <Badge
                                key={g}
                                variant='outline'
                            >
                                {g}
                            </Badge>
                        ))}
                        {!m.live && <Badge variant='outline'>{t.draft}</Badge>}
                        {!m.joined && <Badge variant='outline'>{t.notJoined}</Badge>}
                        {m.own_credentials && <Badge variant='soft'>{en.machine.ownCredential}</Badge>}
                        {m.burnt && (
                            <Badge
                                variant='solid'
                                tone='danger'
                            >
                                {t.burnt}
                            </Badge>
                        )}
                    </>
                }
                actions={<MachineActions machine={m} />}
            />
            <Attention machine={m} />
            <div className='grid items-start gap-4 lg:grid-cols-2'>
                <Status machine={m} />
                <Document machine={m} />
                {m.server && (
                    <ServerSection
                        machine={m}
                        all={all}
                    />
                )}
                {m.relay && (
                    <RelaySection
                        machine={m}
                        all={all}
                    />
                )}
                {m.kind === 'canary' && <CanarySection machine={m} />}
                {(m.server || m.relay) && (
                    <Section
                        title={t.sections.history}
                        wide
                    >
                        <MachineHistory machine={m} />
                    </Section>
                )}
                <SettingsCard machine={m} />
            </div>
        </div>
    )
}

/** What wants looking at: its facts not read, the verdicts naming it, its document refused. */
function Attention({machine: m}: {machine: Machine}) {
    const refused = m.document_state === 'bad'
    const lines = [...(refused ? [m.document] : []), ...(m.problems ?? []), ...(m.warnings ?? [])]
    if (!lines.length) return null
    return (
        <Alert tone={refused || m.burnt || m.down ? 'danger' : 'warning'}>
            <AlertTitle>{t.sections.attention}</AlertTitle>
            <AlertDescription>
                <ul className='flex list-disc flex-col gap-1 pl-4'>
                    {lines.map((line) => (
                        <li key={line}>{line}</li>
                    ))}
                </ul>
            </AlertDescription>
        </Alert>
    )
}

function Status({machine: m}: {machine: Machine}) {
    const h = healthWord(m)
    const op = m.operation
    return (
        <Section title={t.sections.machine}>
            <Fields>
                <Row label={f.health}>
                    <Hint
                        hint={m.health}
                        className={h.tone ? TEXT[h.tone] : undefined}
                    >
                        {h.text}
                    </Hint>
                </Row>
                <Row label={f.seen}>{when(m.seen_at) ?? m.seen}</Row>
                <Row label={f.release}>
                    {m.release && (
                        <span className='flex flex-wrap items-center gap-2'>
                            {mono(m.release)}
                            {m.staged && m.staged !== m.release && (
                                <span className='flex items-center gap-1 text-xs text-(--mz-info-text)'>
                                    <ArrowRight className='size-3' />
                                    {t.staged(m.staged)}
                                </span>
                            )}
                        </span>
                    )}
                </Row>
                <Row label={f.morzer}>{m.morzer && mono(m.morzer)}</Row>
                <Row label={f.managed}>
                    {m.sync?.release && (
                        <span className={m.sync.release.state === 'refused' ? TEXT.warning : undefined}>
                            {t.managed(
                                m.sync.release.hold ? 'hold' : (m.sync.release.version ?? '?'),
                                m.sync.release.state ?? '?',
                                m.sync.release.why === 'not-allowed' ? t.notAllowed : m.sync.release.why,
                            )}
                        </span>
                    )}
                </Row>
                <Row label={f.drift}>
                    {m.drift != null && <span className={m.drift ? TEXT.warning : undefined}>{t.drift(m.drift)}</span>}
                </Row>
                <Row label={f.operation}>
                    {op?.kind && t.operation(op.kind, op.outcome ?? '', when(op.at) ?? en.machines.doc.unknown)}
                </Row>
                <Row label={f.backups}>
                    {m.backup &&
                        (m.backup.last_at
                            ? `${ago(m.backup.last_at)}${m.backup.targets != null ? `, ${t.targets(m.backup.targets)}` : ''}`
                            : (m.backup.problem ?? null))}
                </Row>
                <Row label={f.pushed}>{when(m.backup?.pushed_at)}</Row>
                <Row label={f.factsAt}>{when(m.facts_at)}</Row>
            </Fields>
        </Section>
    )
}

function Document({machine: m}: {machine: Machine}) {
    const s = m.sync
    return (
        <Section title={t.sections.document}>
            <Fields>
                <Row label={f.document}>
                    <DocumentStatus machine={m} />
                </Row>
                <Row label={f.published}>
                    {m.serial && t.serialAt(m.serial, when(m.published_at) ?? en.machines.doc.unknown)}
                </Row>
                <Row label={f.applied}>
                    {s?.applied && t.serialAt(s.applied.serial, when(s.applied.at) ?? en.machines.doc.unknown)}
                </Row>
                <Row label={f.refused}>
                    {s?.refused && (
                        <span className={m.document_state === 'bad' ? TEXT.danger : undefined}>
                            {t.refusedAt(
                                s.refused.serial,
                                when(s.refused.at) ?? en.machines.doc.unknown,
                                [s.refused.why ?? s.refused.step, s.refused.names?.join(', ')]
                                    .filter(Boolean)
                                    .join(': ') || en.machines.doc.noReason,
                            )}
                        </span>
                    )}
                </Row>
                <Row label={f.fetch}>
                    {s?.fetch && (
                        <span className={s.fetch === 'ok' ? undefined : TEXT.warning}>
                            {s.fetch_at ? t.fetchAt(s.fetch, ago(s.fetch_at)) : s.fetch}
                        </span>
                    )}
                </Row>
                <Row label={f.polls}>{m.joined ? pollsEvery(m) : null}</Row>
                {!!s?.pending?.length && <Row label={f.pending}>{mono(s.pending.join(', '))}</Row>}
                <Row label={f.expires}>{when(m.expires_at)}</Row>
            </Fields>
        </Section>
    )
}

function ServerSection({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const s = m.server
    if (!s) return null
    const relays = all.flatMap((r) => {
        const link = r.relay?.links.find((l) => l.group === s.group)
        return link ? [{name: r.name, link}] : []
    })
    return (
        <Section
            title={t.sections.server}
            wide
        >
            {!s.facts && <p className='text-sm text-(--mz-text-dim)'>{en.topology.waiting}</p>}
            <div className='grid gap-x-8 gap-y-2.5 md:grid-cols-2'>
                <Fields>
                    <Row label={f.domain}>{mono(s.domain)}</Row>
                    <Row label={f.port}>{s.port}</Row>
                    <Row label={f.transports}>{s.facts ? <Chips items={s.serves ?? []} /> : null}</Row>
                    <Row label={f.exit}>
                        {s.exit && (
                            <Hint
                                hint={en.topology.exitHint}
                                className='whitespace-nowrap'
                            >
                                {s.exit}
                            </Hint>
                        )}
                    </Row>
                    <Row label={f.upstreams}>
                        {Object.keys(s.upstreams ?? {}).length > 0 && (
                            <Hint
                                hint={t.upstreamsHint}
                                className='flex flex-wrap gap-1'
                            >
                                {Object.entries(s.upstreams ?? {}).map(([tag, u]) => (
                                    <Badge
                                        key={tag}
                                        variant='soft'
                                        tone={u.alive ? 'success' : 'danger'}
                                        className='font-mono text-[11px]'
                                    >
                                        {tag} {u.alive ? t.ms(u.delay_ms ?? 0) : t.down}
                                    </Badge>
                                ))}
                            </Hint>
                        )}
                    </Row>
                    <Row label={f.cert}>
                        <CertDays days={m.cert_days} />
                    </Row>
                    {m.traffic && <Row label={f.traffic}>{t.counted(m.traffic.devices, ago(m.traffic.at))}</Row>}
                </Fields>
                <Fields>
                    <Row label={f.group}>{s.group}</Row>
                    <Row label={f.relays}>
                        {relays.length > 0 && (
                            <ul className='flex flex-col gap-1.5'>
                                {relays.map(({name, link}) => (
                                    <li
                                        key={name}
                                        className='flex flex-wrap items-center gap-2'
                                    >
                                        <MachineLink name={name} />
                                        <Badge
                                            tone={linkTone(link.state)}
                                            variant={linkTone(link.state) ? 'soft' : 'outline'}
                                        >
                                            {en.topology.states[link.state] ?? link.state}
                                        </Badge>
                                        {link.devices != null && (
                                            <span className='text-xs text-(--mz-text-dim)'>
                                                {en.topology.devices(link.devices)}
                                            </span>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Row>
                    <CanaryRows
                        machine={m}
                        all={all}
                    />
                </Fields>
            </div>
        </Section>
    )
}

function RelaySection({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const r = m.relay
    if (!r) return null
    const role = [
        r.spare && t.spare,
        r.standby && t.standby,
        r.standing_in_for &&
            (r.standing_in_pools?.length
                ? t.standsInFor(r.standing_in_for, r.standing_in_pools)
                : t.standsIn(r.standing_in_for)),
        r.cdn_only && t.cdnOnly,
    ].filter(Boolean)
    return (
        <Section
            title={t.sections.relay}
            wide
        >
            {!r.facts && <p className='text-sm text-(--mz-text-dim)'>{en.topology.waiting}</p>}
            <div className='grid gap-x-8 gap-y-2.5 md:grid-cols-2'>
                <Fields>
                    <Row label={f.entry}>{mono(r.entry_host)}</Row>
                    <Row label={f.site}>{mono(r.site)}</Row>
                    <Row label={f.entries}>{r.facts ? <Chips items={r.entries ?? []} /> : null}</Row>
                    <Row label={f.cert}>
                        <CertDays days={m.cert_days} />
                    </Row>
                    <Row label={f.role}>{role.length ? role.join(', ') : null}</Row>
                    <Row label={f.via}>
                        {r.via.length > 0 && (
                            <span className='flex flex-wrap items-center gap-x-2'>
                                {r.via.map((v) => (
                                    <MachineLink
                                        key={v}
                                        name={v}
                                    />
                                ))}
                                <span className='text-xs text-(--mz-text-dim)'>{r.via_link}</span>
                            </span>
                        )}
                    </Row>
                </Fields>
                <Fields>
                    <CanaryRows
                        machine={m}
                        all={all}
                    />
                    <Row label={f.traffic}>{m.traffic && t.counted(m.traffic.devices, ago(m.traffic.at))}</Row>
                    <Row label={f.addresses}>
                        {m.addresses && t.countedAt(m.addresses.devices, ago(m.addresses.at))}
                    </Row>
                </Fields>
            </div>
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>{t.groupColumns.group}</TableHead>
                        <TableHead>{t.groupColumns.state}</TableHead>
                        <TableHead>{t.groupColumns.servers}</TableHead>
                        <TableHead>{t.groupColumns.devices}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {r.links.map((l) => {
                        const servers = Object.entries(l.servers ?? {})
                        // The fastest leg that answered: the one the relay's balancer takes.
                        const fastest = Math.min(...Object.values(l.ms ?? {}))
                        return (
                            <TableRow key={l.group}>
                                <TableCell className='font-medium'>{l.group}</TableCell>
                                <TableCell>
                                    <Badge
                                        tone={linkTone(l.state)}
                                        variant={linkTone(l.state) ? 'soft' : 'outline'}
                                    >
                                        {en.topology.states[l.state] ?? l.state}
                                    </Badge>
                                </TableCell>
                                <TableCell className='text-xs'>
                                    {servers.length ? (
                                        <Hint
                                            hint={servers
                                                .map(
                                                    ([host, ok]) =>
                                                        `${host}: ${ok ? t.through : t.down}${l.ms?.[host] != null ? `, ${t.ms(l.ms[host])}` : ''}`,
                                                )
                                                .join(', ')}
                                        >
                                            {t.servers(servers.filter(([, ok]) => ok).length, servers.length)}
                                            {Number.isFinite(fastest) && (
                                                <span className='text-(--mz-text-dim)'> · {t.ms(fastest)}</span>
                                            )}
                                        </Hint>
                                    ) : (
                                        t.none
                                    )}
                                </TableCell>
                                <TableCell className='text-xs text-(--mz-text-dim)'>
                                    {l.devices != null
                                        ? l.list_age != null
                                            ? t.listed(l.devices, l.list_age)
                                            : en.topology.devices(l.devices)
                                        : t.none}
                                </TableCell>
                            </TableRow>
                        )
                    })}
                </TableBody>
            </Table>
        </Section>
    )
}

/** A server's or relay's paths as its canaries found them, and which canaries watch it. */
function CanaryRows({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const watchers = all.filter((c) => c.kind === 'canary' && c.watches?.includes(m.name))
    const found = m.burnt || Object.keys(m.paths ?? {}).length > 0
    return (
        <>
            <Row label={t.sections.paths}>
                {found ? (
                    <PathChips machine={m} />
                ) : (
                    <span className='text-(--mz-text-dim)'>{watchers.length ? t.noReading : t.noPaths}</span>
                )}
            </Row>
            <Row label={f.watchedBy}>
                {watchers.length > 0 && (
                    <span className='flex flex-wrap gap-x-2'>
                        {watchers.map((c) => (
                            <MachineLink
                                key={c.name}
                                name={c.name}
                            />
                        ))}
                    </span>
                )}
            </Row>
        </>
    )
}

const yesNo = (v?: boolean | null) => (v == null ? null : v ? t.yes : t.no)

/** A canary's own: what it watches, when it read, its own network; then each target's reading. */
function CanarySection({machine: m}: {machine: Machine}) {
    const readings = Object.entries(m.readings ?? {})
    return (
        <Section
            title={t.sections.canary}
            wide
        >
            <Fields>
                <Row label={f.watches}>
                    {!!m.watches?.length && (
                        <span className='flex flex-wrap gap-x-2'>
                            {m.watches.map((w) => (
                                <MachineLink
                                    key={w}
                                    name={w}
                                />
                            ))}
                        </span>
                    )}
                </Row>
                <Row label={f.pools}>
                    {m.settings.kind === 'canary' &&
                        (m.settings.pools?.length ? m.settings.pools.join(', ') : t.everyDevice)}
                </Row>
                <Row label={f.readingAt}>{when(m.reading_at)}</Row>
                <Row label={f.internet}>
                    {m.internet != null && (
                        <span className='flex items-center gap-2'>
                            <Badge
                                variant='soft'
                                tone={m.internet ? 'success' : 'danger'}
                            >
                                {m.internet ? t.reached : t.down}
                            </Badge>
                            {m.direct_ms != null && (
                                <span className='text-xs text-(--mz-text-dim)'>{t.ms(m.direct_ms)}</span>
                            )}
                        </span>
                    )}
                </Row>
            </Fields>
            {readings.length ? (
                readings.map(([key, r]) => (
                    <TargetReading
                        key={key}
                        target={key}
                        reading={r}
                    />
                ))
            ) : (
                <p className='text-sm text-(--mz-text-dim)'>{t.noReading}</p>
            )}
        </Section>
    )
}

/** One target's reading, <machine>@<group>: what it reached, what stops REALITY, each path through or not. */
function TargetReading({target, reading: r}: {target: string; reading: Reading}) {
    const paths = Object.entries(r.paths ?? {})
    const cdn = Object.entries(r.cdn ?? {})
    const flag = (ok?: boolean) =>
        ok == null ? (
            <span className='text-(--mz-text-muted)'>{t.none}</span>
        ) : (
            <span className={ok ? TEXT.success : TEXT.danger}>{ok ? t.yes : t.no}</span>
        )
    return (
        <section
            aria-label={target}
            className='flex flex-col gap-3 border-t border-(--mz-border) pt-4'
        >
            <h3 className='font-mono text-sm font-medium'>{target}</h3>
            <div className='grid gap-x-8 gap-y-2.5 md:grid-cols-2'>
                <Fields>
                    <Row label={f.address}>{mono(r.address)}</Row>
                    <Row label={f.blockedBy}>
                        {r.blocked_by && (
                            <span className={TEXT.danger}>{t.blockedBy[r.blocked_by] ?? r.blocked_by}</span>
                        )}
                    </Row>
                </Fields>
                <Fields>
                    <Row label={f.split}>{yesNo(r.reality_split)}</Row>
                    <Row label={f.burst}>{r.burst == null ? null : r.burst ? t.blocked : t.through}</Row>
                    <Row label={f.cdn}>
                        {cdn.length > 0 && (
                            <Chips
                                items={cdn.map(([name]) => {
                                    const why = r.cdn_why?.[name]
                                    return why ? `${name}: ${t.cdnWhy[why]}` : name
                                })}
                                tone={(item) => (r.cdn?.[item.split(': ')[0] ?? item] ? 'success' : 'danger')}
                            />
                        )}
                    </Row>
                </Fields>
            </div>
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
                        {paths.map(([path, ok]) => {
                            const stalled = r.stalled?.[path]
                            return (
                                <TableRow key={path}>
                                    <TableCell className='font-mono text-xs'>{path}</TableCell>
                                    <TableCell>
                                        <span className='flex flex-wrap items-center gap-2'>
                                            <Badge
                                                variant='soft'
                                                tone={ok ? 'success' : 'danger'}
                                            >
                                                {ok ? t.through : t.blocked}
                                            </Badge>
                                            {stalled != null && (
                                                <span className='text-xs text-(--mz-text-dim)'>
                                                    {t.stalled(stalled)}
                                                </span>
                                            )}
                                            {r.stalled_up?.includes(path) && (
                                                <span className='text-xs text-(--mz-text-dim)'>{t.stalledUp}</span>
                                            )}
                                        </span>
                                    </TableCell>
                                    <TableCell
                                        numeric
                                        className='text-xs'
                                    >
                                        {r.latency_ms?.[path] != null ? t.ms(r.latency_ms[path]) : t.none}
                                    </TableCell>
                                    <TableCell className='text-xs'>{flag(r.udp?.[path])}</TableCell>
                                    <TableCell className='text-xs'>{flag(r.ipv6?.[path])}</TableCell>
                                </TableRow>
                            )
                        })}
                    </TableBody>
                </Table>
            ) : (
                <p className='text-sm text-(--mz-text-dim)'>{t.noReading}</p>
            )}
        </section>
    )
}
