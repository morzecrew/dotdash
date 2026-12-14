import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {CircleArrowUp, Copy, LoaderCircle, Server, Trash2} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {networkQuery} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {useSlow} from '@/shared/slow'
import {KpiTile} from '@/shared/ui/KpiTile'
import {PageHeader} from '@/shared/ui/PageHeader'
import {StatusText, Tag} from '@/shared/ui/StatusText'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {Tabs} from '@/shared/ui/Tabs'
import {Hint, Tip} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'
import {KIND_ICON} from '@/shared/ui/MachineTag'

import {channelOf, kindLabel, machineQuery, machinesQuery, shownName, ticketQuery, type Machine} from './api'
import {DocumentTab} from './Document'
import {agoParts, agoText, CERT_WARN, healthOf, pollsEvery} from './health'
import {MachineHistory} from './History'
import {ChangeCover, useCover} from './AddCover'
import {
    AppOverview,
    CanaryOverview,
    offCount,
    PathsTab,
    RelayOverview,
    ServerOverview,
    UtilityOverview,
} from './Overview'
import {updateOffer, type Channel, type Offer} from './release'
import {MachineActions, TicketDialog, UpdateDialog} from './Tickets'

const t = en.machines
const p = t.page

/** "eu-a", "eu-a and eu-b", "eu-a, eu-b and eu-c". */
export const and = (names: string[]) =>
    names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? null)

/** The devices a server's group has, as the relays carrying it list them. */
function groupDevices(group: string, all: Machine[]) {
    const counts = all.flatMap(
        (r) => r.relay?.links.flatMap((l) => (l.group === group && l.devices != null ? [l.devices] : [])) ?? [],
    )
    return counts.length ? Math.max(...counts) : null
}

/** The one line under its name: what it does, from what its facts say. */
export function sentence(m: Machine, all: Machine[]): string {
    const s = t.sentence
    if (!m.joined) return s.notJoined
    if (m.server) {
        const group = m.server.group
        const relays = all.filter((r) => r.relay?.links.some((l) => l.group === group)).map((r) => r.name)
        return s.server(group, and(relays), groupDevices(group, all) ?? m.traffic?.devices ?? null)
    }
    if (m.relay) {
        const links = m.relay.links
        const devices = links.some((l) => l.devices != null) ? links.reduce((n, l) => n + (l.devices ?? 0), 0) : null
        return s.relay(and(links.map((l) => l.group)), devices)
    }
    if (m.kind === 'app') {
        const host = all.find((x) => x.name === m.host)
        const serves = host?.site?.serves === 'app' && host.site.app === m.product
        return serves ? s.appServes(m.host ?? '') : s.appIdle(m.host ?? '')
    }
    if (m.kind === 'canary') {
        const targets = Object.keys(m.readings ?? {})
        if (!targets.length) return s.canaryNone
        return s.canary(targets.length, new Set(targets.map((k) => k.split('@')[0])).size)
    }
    // acme-dns, by the zone its facts name; nothing else yet, so the line falls to when its row was written.
    return m.acme_dns ? s.acme(m.acme_dns.zone) : ''
}

export type Trouble = {tone: 'warn' | 'bad'; line: string; then?: string}

/** What is wrong with it, worst first, for the header: each a tone and a line; never what its Health tile says. */
export function troubles(m: Machine): Trouble[] {
    const h = p.header
    const out: Trouble[] = []
    if (m.burnt) out.push({tone: 'bad', line: h.burnt, then: h.outOfLinks})
    if (m.internet === false) out.push({tone: 'bad', line: h.offline, then: h.offlineSays})
    // A newer morzer wrote its row: the manager's reads none of it, and sends it nothing.
    if (m.newer) out.push({tone: 'bad', line: t.health.newerDetail(m.newer)})
    if (m.document_state === 'bad') out.push({tone: 'bad', line: m.newer ? h.older : h.refused})
    if (healthOf(m).word !== t.health.problem) for (const line of m.problems ?? []) out.push({tone: 'warn', line})
    if (m.cert_days != null && m.cert_days < CERT_WARN)
        out.push({tone: m.cert_days < 7 ? 'bad' : 'warn', line: h.certEnds(m.cert_days)})
    for (const line of m.warnings ?? []) out.push({tone: 'warn', line})
    return out
}

/**
 * One sentence: what it does, then the one thing wrong, if any, or when its row was written: that only while its
 * Health tile says healthy, as the tile gives the row's age otherwise.
 */
function Status({machine: m, all}: {machine: Machine; all: Machine[]}) {
    const seen = m.seen_at && healthOf(m).tone === 'ok' ? p.header.seen(agoText(m.seen_at)) : null
    const head = m.burnt || m.internet === false ? null : sentence(m, all)
    return (
        <StatusLine
            head={head}
            wrong={troubles(m)}
            otherwise={seen}
        />
    )
}

/**
 * A page's status sentence: what it is, then the first thing wrong, cut to the line's width, with every one whole in
 * its tooltip; else `otherwise`.
 */
export function StatusLine({head, wrong, otherwise}: {head: ReactNode; wrong: Trouble[]; otherwise?: ReactNode}) {
    const first = wrong[0]
    const sep = <span className='k-sep'>·</span>
    return (
        <>
            {head}
            {head && (first || otherwise) && sep}
            {first ? (
                <Hint
                    content={
                        <span className='flex flex-col gap-1'>
                            {wrong.map((w) => (
                                <span key={w.line}>{w.line}</span>
                            ))}
                        </span>
                    }
                >
                    <span
                        tabIndex={0}
                        className='k-tip inline-flex max-w-full min-w-0 flex-[1_1_12rem] items-center gap-1.5'
                    >
                        <StatusText
                            tone={first.tone}
                            icon
                            className='min-w-0'
                        >
                            <span className='truncate'>{first.line}</span>
                        </StatusText>
                        {wrong.length > 1 && <span className='shrink-0'>{p.header.more(wrong.length - 1)}</span>}
                    </span>
                </Hint>
            ) : (
                otherwise
            )}
            {first?.then && (
                <>
                    {sep}
                    {first.then}
                </>
            )}
        </>
    )
}

type Tab = 'overview' | 'paths' | 'history' | 'document'

export function MachinePage({name}: {name: string}) {
    const m = useSuspenseQuery(machineQuery(name)).data
    const all = useQuery(machinesQuery).data ?? []
    const channel = useQuery(networkQuery).data?.channels?.[channelOf(m)]
    // A client and a cover app publish no facts: a client's page is its document; a cover app's Overview is its host's.
    const reads = m.kind !== 'client' && m.kind !== 'app'
    const app = m.kind === 'app'
    const [tab, setTab] = useState<Tab>(reads || app ? 'overview' : 'document')
    const [settings, setSettings] = useState(false)
    const [changing, setChanging] = useState(false)
    const [dropping, setDropping] = useState(false)
    const cover = useCover(m.host ?? '')
    const host = all.find((x) => x.name === m.host)
    const served = host?.site?.serves === 'app' && host.site.app === m.product
    const offer = updateOffer(m, channel)
    const slow = useSlow()
    const off = reads ? offCount(m, all, slow) : 0
    // A canary's paths are its Overview's table: only a server or relay has a Paths tab, or a History.
    const target = m.kind === 'server' || m.kind === 'relay'
    const tabs = [
        ...(reads || app ? [{value: 'overview' as const, label: t.pageTabs.overview}] : []),
        ...(target ? [{value: 'paths' as const, label: t.pageTabs.paths, count: off || undefined, warn: off > 0}] : []),
        ...(reads && m.kind !== 'utility' ? [{value: 'history' as const, label: t.pageTabs.history}] : []),
        {value: 'document' as const, label: t.pageTabs.document},
    ]
    // A tab this machine hasn't, kept from the page before (a relay's Paths, then a canary in it), opens its first.
    const shown = tabs.some((x) => x.value === tab) ? tab : (tabs[0]?.value ?? 'document')
    const toPaths = () => setTab('paths')
    return (
        <div key={m.name}>
            <PageHeader
                icon={KIND_ICON[m.kind] ?? Server}
                title={
                    <>
                        {shownName(m)} <Tag>{m.kind === 'app' ? en.forms.kinds.app : kindLabel(m)}</Tag>
                        {m.burnt && <Tag tone='bad'>{p.burnt}</Tag>}
                        {!m.live && <Tag tone='draft'>{t.draft}</Tag>}
                        {m.removed && <Tag tone='draft'>{t.removed}</Tag>}
                    </>
                }
                status={
                    <Status
                        machine={m}
                        all={all}
                    />
                }
                actions={
                    <MachineActions
                        machine={m}
                        offer={offer}
                        settings={settings}
                        onSettings={setSettings}
                        onCover={app && host?.joined && served ? () => setChanging(true) : undefined}
                        onUninstall={app ? () => setDropping(true) : undefined}
                    />
                }
            />
            <div className='k-kpis mp-kpis'>
                <HealthTile machine={m} />
                <DocumentTile machine={m} />
                <ReleaseTile
                    machine={m}
                    offer={offer}
                    channel={channel}
                />
                {m.kind === 'canary' ? <ReadingTile machine={m} /> : reads && <CertTile days={m.cert_days} />}
                <Since
                    label={p.tiles.backup}
                    at={m.backup?.last_at}
                    sub={
                        m.backup?.problem ??
                        (m.backup?.targets != null ? p.tiles.onTargets(m.backup.targets) : undefined)
                    }
                    tone={m.backup?.problem ? 'warn' : undefined}
                />
            </div>
            <Tabs
                aria-label={p.label}
                className='mp-tabs'
                value={shown}
                onChange={setTab}
                tabs={tabs}
            />
            <div
                role='tabpanel'
                aria-label={tabs.find((x) => x.value === shown)?.label}
                className='mp-body'
            >
                {shown === 'overview' && m.server && (
                    <ServerOverview
                        machine={m}
                        all={all}
                        onPaths={toPaths}
                    />
                )}
                {shown === 'overview' && m.relay && (
                    <RelayOverview
                        machine={m}
                        all={all}
                        onPaths={toPaths}
                    />
                )}
                {shown === 'overview' && m.kind === 'canary' && (
                    <CanaryOverview
                        machine={m}
                        all={all}
                    />
                )}
                {shown === 'overview' && m.kind === 'utility' && <UtilityOverview machine={m} />}
                {shown === 'overview' && app && (
                    <AppOverview
                        machine={m}
                        all={all}
                    />
                )}
                {shown === 'paths' && (
                    <PathsTab
                        machine={m}
                        all={all}
                    />
                )}
                {shown === 'history' && <MachineHistory machine={m} />}
                {shown === 'document' && (
                    <DocumentTab
                        machine={m}
                        offer={offer}
                        onSettings={() => setSettings(true)}
                    />
                )}
            </div>
            {app && changing && host && (
                <ChangeCover
                    host={host.name}
                    serving={m}
                    all={all}
                    open
                    onOpenChange={setChanging}
                    onInstall={(product) => cover.onHost('install', product, () => setChanging(false))}
                    onUninstall={(a) => cover.uninstall(a, () => setChanging(false))}
                    pending={cover.make.isPending}
                />
            )}
            {app && (
                <ConfirmDialog
                    open={dropping}
                    onOpenChange={setDropping}
                    title={en.machines.overview.cover.uninstallTitle(kindLabel(m), m.host ?? '')}
                    description={en.machines.overview.cover.uninstallLine(kindLabel(m), m.host ?? '', served)}
                    confirm={en.machine.makeTicket}
                    icon={Trash2}
                    danger
                    onConfirm={() => cover.uninstall(m, () => setDropping(false))}
                />
            )}
            <TicketDialog
                issued={cover.issued}
                onClose={cover.close}
            />
        </div>
    )
}

/** A sentence for the sub line of a tile with mp-kpi-wrap: two lines of it, the whole in its tooltip. */
const sentenceSub = (text?: string) =>
    text && (
        <Hint content={text}>
            <span tabIndex={0}>{text}</span>
        </Hint>
    )

function HealthTile({machine: m}: {machine: Machine}) {
    const h = healthOf(m)
    return (
        <KpiTile
            className='mp-kpi-wrap'
            label={p.tiles.health}
            value={h.word}
            sub={h.tip ? <Tip content={h.tip}>{h.detail}</Tip> : sentenceSub(h.detail)}
            tone={h.tone === 'ok' ? undefined : h.tone === 'unknown' ? 'muted' : h.tone}
        />
    )
}

/** A tile whose figure is a time ago: "6 h ago". */
function Since({label, at, sub, tone}: {label: ReactNode; at?: number | null; sub?: ReactNode; tone?: 'warn' | 'bad'}) {
    const [n, unit] = at ? agoParts(at) : [null, undefined]
    return (
        <KpiTile
            label={label}
            value={n ?? en.common.none}
            unit={unit}
            sub={sub}
            tone={tone ?? (n == null ? 'muted' : undefined)}
        />
    )
}

/** The day a certificate with days left ends: "3 Feb". */
const endsOn = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})

function CertTile({days}: {days?: number | null}) {
    const k = p.tiles
    if (days == null)
        return (
            <KpiTile
                label={k.cert}
                value={en.common.none}
                tone='muted'
            />
        )
    const ends = endsOn(days)
    return (
        <KpiTile
            label={k.cert}
            value={days}
            unit={k.days(days)}
            sub={k.ends(ends)}
            tone={days < 7 ? 'bad' : days < CERT_WARN ? 'warn' : undefined}
        />
    )
}

/** A canary's in the certificate's place: its last reading, and its own line. */
function ReadingTile({machine: m}: {machine: Machine}) {
    const k = p.tiles
    const down = m.internet === false
    return (
        <Since
            label={k.reading}
            at={m.reading_at}
            sub={down ? k.ownDown : m.direct_ms != null ? k.ownLine(m.direct_ms) : undefined}
            tone={down ? 'bad' : undefined}
        />
    )
}

/** Its document in a word, the serial behind a copy button: never the tile's value. */
function DocumentTile({machine: m}: {machine: Machine}) {
    const k = p.tiles
    const d = k.doc
    const s = m.sync
    const serial = m.serial
    let value: string = d.none
    let sub: ReactNode = m.joined ? pollsEvery(m) : undefined
    let tone: 'bad' | 'muted' | undefined = 'muted'
    if (serial && s?.enabled) {
        tone = undefined
        if (s.applied && s.applied.serial >= serial) {
            value = d.applied
            sub = s.applied.at ? agoText(s.applied.at) : undefined
        } else if (s.refused && s.refused.serial >= serial) {
            value = d.refused
            tone = 'bad'
            const why = s.refused.why ?? s.refused.step ?? t.doc.noReason
            sub = s.refused.at ? `${why} · ${agoText(s.refused.at)}` : why
        } else {
            value = d.sent
            const since = m.published_at && agoParts(m.published_at)
            sub = <span className='k-status--info'>{since ? d.waiting(`${since[0]} ${since[1]}`) : d.waitingNow}</span>
        }
    } else if (serial) {
        // Sync off; or none in its row, not following, and why under it.
        value = s ? m.document : d.notFollowing
        tone = 'bad'
        sub = s ? undefined : sentenceSub(m.newer ? p.header.older : d.notFollowingWhy)
    }
    const copy = () =>
        serial && void navigator.clipboard.writeText(String(serial)).then(() => toast({title: en.common.copied}))
    return (
        <KpiTile
            label={
                <span className='mp-kpi-head w-full'>
                    {k.document}
                    {serial && (
                        <Hint
                            content={
                                <>
                                    {t.doc.serial(serial)}
                                    {m.published_at && (
                                        <>
                                            <br />
                                            <span className='k-muted'>{d.copyHint(agoText(m.published_at))}</span>
                                        </>
                                    )}
                                </>
                            }
                        >
                            <button
                                type='button'
                                className='mp-icon-btn'
                                aria-label={d.copy(serial)}
                                onClick={copy}
                            >
                                <Copy className='k-icon k-icon--sm' />
                            </button>
                        </Hint>
                    )}
                </span>
            }
            className='mp-kpi-wrap'
            value={value}
            sub={sub}
            tone={tone}
        />
    )
}

/**
 * Its release, and what an update would do: Update to the channel's newest or to what its channel staged; while its
 * ticket waits or runs, updating; once it ran, done or failed. A state the data doesn't say is not drawn.
 */
function ReleaseTile({machine: m, offer, channel}: {machine: Machine; offer: Offer | null; channel?: Channel}) {
    const k = p.tiles
    const r = p.release
    const [open, setOpen] = useState<Offer | null>(null)
    const u = m.update
    const said = useQuery({...ticketQuery(u?.ref ?? ''), enabled: u?.state === 'failed'}).data?.said
    let sub: ReactNode = m.morzer ? k.morzer(m.morzer) : undefined
    let action: ReactNode = null
    if (m.updating)
        sub = (
            <span className='k-status k-status--info'>
                <LoaderCircle className='k-icon k-icon--sm k-icon--spin' />
                {r.updating(m.updating)}
            </span>
        )
    else if (u && (u.state === 'pending' || u.state === 'running'))
        sub = (
            <span className='k-status k-status--info'>
                <LoaderCircle className='k-icon k-icon--sm k-icon--spin' />
                {u.state === 'running' ? r.updating(u.version) : r.waiting(u.version)}
            </span>
        )
    else if (u?.state === 'failed')
        sub = (
            <Hint content={said ?? r.failedHint}>
                <span
                    tabIndex={0}
                    className='k-tip k-status--bad'
                >
                    {r.failed(u.version)}
                </span>
            </Hint>
        )
    else if (u?.state === 'done' && m.release !== u.version) sub = r.done(u.version)
    else if (offer)
        action = (
            <button
                type='button'
                className='k-btn k-btn--link mp-tile-action'
                onClick={() => setOpen(offer)}
            >
                <CircleArrowUp className='k-icon k-icon--sm' />
                {r.updateTo(offer.version)}
            </button>
        )
    else if (m.release && channel?.state === 'stale') sub = r.stale
    return (
        <>
            <KpiTile
                label={k.release}
                value={m.release ?? en.common.none}
                tone={m.release ? undefined : 'muted'}
                action={action}
                sub={action ? undefined : sub}
            />
            {open && (
                <UpdateDialog
                    machine={m}
                    offer={open}
                    onClose={() => setOpen(null)}
                />
            )}
        </>
    )
}
