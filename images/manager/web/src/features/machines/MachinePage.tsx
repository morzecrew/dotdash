import {
    Alert,
    AlertDescription,
    AlertTitle,
    Badge,
    PageHeader,
    Stat,
    StatGroup,
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
    type Tone,
} from '@morze/ui'
import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {ArrowRight, ChevronLeft, Eye, RadioTower, Server, Smartphone} from 'lucide-react'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {KeyValue, KeyValueList} from '@/shared/ui/KeyValue'

import {machineQuery, machinesQuery, type Machine} from './api'
import {DocumentStatus, StatusDot, TEXT} from './badges'
import {CERT_WARN, documentLine, healthWord, pollsEvery} from './health'
import {MachineHistory} from './History'
import {CanaryOverview, Panel, PathsTab, RelayOverview, ServerOverview} from './Overview'
import {MachineActions} from './Tickets'

const t = en.machines
const g = t.glance

const KIND_ICON = {server: Server, relay: RadioTower, canary: Eye, client: Smartphone} as Record<string, typeof Server>
const when = (at?: number | null) => (at ? ago(at) : null)
const mono = (text?: string | null) => (text ? <span className='font-mono text-xs'>{text}</span> : null)

/** The one line under its name: what it does, from what its facts say. */
export function sentence(m: Machine, all: Machine[]): string {
    const s = t.sentence
    if (!m.joined) return s.notJoined
    if (m.server) {
        const group = m.server.group
        const relays = all.filter((r) => r.relay?.links.some((l) => l.group === group)).length
        return s.server(m.server.serves?.length ?? 0, relays, m.traffic?.devices)
    }
    if (m.relay)
        return s.relay(
            m.relay.links.map((l) => l.group),
            m.traffic?.devices,
        )
    if (m.kind === 'canary') return s.canary(m.watches?.length ?? 0, when(m.reading_at))
    return m.document
}

export function MachinePage({name}: {name: string}) {
    const m = useSuspenseQuery(machineQuery(name)).data
    const all = useQuery(machinesQuery).data ?? []
    const Icon = KIND_ICON[m.kind] ?? Server
    const reads = m.kind !== 'client'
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
                        <span className='inline-flex items-center gap-1.5 text-sm text-(--mz-text-dim)'>
                            <Icon
                                aria-hidden
                                className='size-4'
                            />
                            {m.groups.length
                                ? t.kindIn(en.forms.kinds[m.kind] ?? m.kind, m.groups.join(', '))
                                : (en.forms.kinds[m.kind] ?? m.kind)}
                        </span>
                        {!m.live && <Badge variant='outline'>{t.draft}</Badge>}
                        {!m.joined && <Badge variant='outline'>{t.notJoined}</Badge>}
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
                description={sentence(m, all)}
                actions={<MachineActions machine={m} />}
            />
            <Attention machine={m} />
            <Glance machine={m} />
            <Tabs
                key={m.name}
                defaultValue={reads ? 'overview' : 'document'}
            >
                <TabsList
                    variant='line'
                    aria-label={t.page}
                >
                    {reads && <TabsTrigger value='overview'>{t.pageTabs.overview}</TabsTrigger>}
                    {reads && <TabsTrigger value='paths'>{t.pageTabs.paths}</TabsTrigger>}
                    {reads && <TabsTrigger value='history'>{t.pageTabs.history}</TabsTrigger>}
                    <TabsTrigger value='document'>{t.pageTabs.document}</TabsTrigger>
                </TabsList>
                {reads && (
                    <TabsContent value='overview'>
                        {m.server && (
                            <ServerOverview
                                machine={m}
                                all={all}
                            />
                        )}
                        {m.relay && (
                            <RelayOverview
                                machine={m}
                                all={all}
                            />
                        )}
                        {m.kind === 'canary' && <CanaryOverview machine={m} />}
                    </TabsContent>
                )}
                {reads && (
                    <TabsContent value='paths'>
                        <PathsTab
                            machine={m}
                            all={all}
                        />
                    </TabsContent>
                )}
                {reads && (
                    <TabsContent value='history'>
                        <MachineHistory machine={m} />
                    </TabsContent>
                )}
                <TabsContent value='document'>
                    <DocumentTab machine={m} />
                </TabsContent>
            </Tabs>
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
            <AlertTitle>{t.attention}</AlertTitle>
            <AlertDescription>
                <ul className='flex list-disc flex-col gap-0.5 pl-4'>
                    {lines.map((line) => (
                        <li key={line}>{line}</li>
                    ))}
                </ul>
            </AlertDescription>
        </Alert>
    )
}

const DOC_TONE: Record<Machine['document_state'], Tone | undefined> = {ok: undefined, pending: 'warning', bad: 'danger'}

/** The figures at a glance: its services, its document, its release, its certificate, its backup, its facts. */
function Glance({machine: m}: {machine: Machine}) {
    const h = healthWord(m)
    const staged = m.staged && m.staged !== m.release ? m.staged : null
    const cert = m.cert_days
    const backup = m.backup
    return (
        <StatGroup minItemWidth={150}>
            <Stat
                label={g.services}
                value={h.text}
                tone={h.tone}
                hint={m.seen_at ? t.seen(ago(m.seen_at)) : m.seen}
                info={g.servicesInfo}
            />
            <Stat
                label={g.document}
                value={m.serial ? g.doc(m.serial, m.document_state) : t.none}
                tone={m.serial ? DOC_TONE[m.document_state] : undefined}
                hint={m.sync?.fetch_at ? g.fetched(ago(m.sync.fetch_at)) : m.joined ? pollsEvery(m) : undefined}
                info={documentLine(m)}
            />
            <Stat
                label={g.release}
                value={
                    m.release ? (
                        <span className='inline-flex items-center gap-1.5'>
                            {m.release}
                            {staged && (
                                <>
                                    <ArrowRight
                                        aria-label={g.staged}
                                        className='size-4 text-(--mz-info-text)'
                                    />
                                    <span className='text-(--mz-info-text)'>{staged}</span>
                                </>
                            )}
                        </span>
                    ) : (
                        t.none
                    )
                }
                hint={m.morzer ? g.morzer(m.morzer) : undefined}
                info={staged ? g.stagedInfo : g.releaseInfo}
            />
            {(m.server || m.relay) && (
                <Stat
                    label={g.cert}
                    value={cert != null ? t.days(cert) : t.none}
                    tone={cert == null ? undefined : cert < 7 ? 'danger' : cert < CERT_WARN ? 'warning' : undefined}
                    hint={m.server?.domain ?? m.relay?.entry_host ?? undefined}
                    info={g.certInfo}
                />
            )}
            <Stat
                label={g.backup}
                value={backup?.last_at ? ago(backup.last_at) : t.none}
                tone={backup?.problem ? 'warning' : undefined}
                hint={backup?.problem ?? (backup?.targets != null ? g.onTargets(backup.targets) : undefined)}
                info={g.backupInfo}
            />
            <Stat
                label={g.facts}
                value={when(m.facts_at) ?? t.none}
                tone={m.drift ? 'warning' : undefined}
                hint={m.drift != null ? t.drift(m.drift) : undefined}
                info={g.factsInfo}
            />
        </StatGroup>
    )
}

/** Its document, its sync and release, its backups and what its row says: read, label by label. */
function DocumentTab({machine: m}: {machine: Machine}) {
    const s = m.sync
    const op = m.operation
    const unknown = t.doc.unknown
    const release = s?.release
    return (
        <div className='grid items-start gap-4 lg:grid-cols-2'>
            <Panel title={t.panels.document}>
                <KeyValueList>
                    <KeyValue label={t.fields.document}>
                        <DocumentStatus machine={m} />
                    </KeyValue>
                    <KeyValue label={t.fields.published}>
                        {m.serial && t.serialAt(m.serial, when(m.published_at) ?? unknown)}
                    </KeyValue>
                    <KeyValue label={t.fields.applied}>
                        {s?.applied && t.serialAt(s.applied.serial, when(s.applied.at) ?? unknown)}
                    </KeyValue>
                    <KeyValue label={t.fields.refused}>
                        {s?.refused && (
                            <span className={m.document_state === 'bad' ? TEXT.danger : undefined}>
                                {t.refusedAt(
                                    s.refused.serial,
                                    when(s.refused.at) ?? unknown,
                                    [s.refused.why ?? s.refused.step, s.refused.names?.join(', ')]
                                        .filter(Boolean)
                                        .join(': ') || t.doc.noReason,
                                )}
                            </span>
                        )}
                    </KeyValue>
                    <KeyValue label={t.fields.fetch}>
                        {s?.fetch && (
                            <span className={s.fetch === 'ok' ? undefined : TEXT.warning}>
                                {s.fetch_at ? t.fetchAt(s.fetch, ago(s.fetch_at)) : s.fetch}
                            </span>
                        )}
                    </KeyValue>
                    <KeyValue label={t.fields.polls}>{m.joined ? pollsEvery(m) : null}</KeyValue>
                    {!!s?.pending?.length && <KeyValue label={t.fields.pending}>{mono(s.pending.join(', '))}</KeyValue>}
                    <KeyValue label={t.fields.expires}>{when(m.expires_at)}</KeyValue>
                </KeyValueList>
            </Panel>
            <Panel title={t.panels.release}>
                <KeyValueList>
                    <KeyValue label={t.fields.release}>{mono(m.release)}</KeyValue>
                    {m.staged && m.staged !== m.release && (
                        <KeyValue label={t.fields.staged}>{mono(m.staged)}</KeyValue>
                    )}
                    <KeyValue label={t.fields.morzer}>{mono(m.morzer)}</KeyValue>
                    <KeyValue label={t.fields.managed}>
                        {release && (
                            <span className={release.state === 'refused' ? TEXT.warning : undefined}>
                                {t.managed(
                                    release.hold ? 'hold' : (release.version ?? '?'),
                                    release.state ?? '?',
                                    release.why === 'not-allowed' ? t.notAllowed : release.why,
                                )}
                            </span>
                        )}
                    </KeyValue>
                    <KeyValue label={t.fields.operation}>
                        {op?.kind && t.operation(op.kind, op.outcome ?? '', when(op.at) ?? unknown)}
                    </KeyValue>
                    <KeyValue label={t.fields.drift}>
                        {m.drift != null && (
                            <span className={m.drift ? TEXT.warning : undefined}>{t.drift(m.drift)}</span>
                        )}
                    </KeyValue>
                </KeyValueList>
            </Panel>
            <Panel title={t.panels.backups}>
                <KeyValueList>
                    <KeyValue label={t.fields.backups}>
                        {m.backup?.last_at &&
                            `${ago(m.backup.last_at)}${m.backup.targets != null ? `, ${t.targets(m.backup.targets)}` : ''}`}
                    </KeyValue>
                    {m.backup?.problem && (
                        <KeyValue label={t.fields.problem}>
                            <span className={TEXT.warning}>{m.backup.problem}</span>
                        </KeyValue>
                    )}
                    <KeyValue label={t.fields.pushed}>{when(m.backup?.pushed_at)}</KeyValue>
                    <KeyValue label={en.machine.folder}>{m.folder && mono(`backups/${m.folder}/`)}</KeyValue>
                </KeyValueList>
            </Panel>
            <Panel title={t.panels.machine}>
                <KeyValueList>
                    <KeyValue label={t.fields.seen}>{when(m.seen_at) ?? m.seen}</KeyValue>
                    <KeyValue label={t.fields.factsAt}>{when(m.facts_at)}</KeyValue>
                    <KeyValue label={t.fields.credential}>{m.own_credentials ? t.own : t.managers}</KeyValue>
                    {m.server && (
                        <KeyValue label={t.fields.traffic}>
                            {m.traffic && t.counted(m.traffic.devices, ago(m.traffic.at))}
                        </KeyValue>
                    )}
                </KeyValueList>
            </Panel>
        </div>
    )
}
