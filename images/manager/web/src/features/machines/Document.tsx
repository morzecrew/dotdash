import {CircleArrowUp, Clock, RefreshCw, Route} from 'lucide-react'
import {useQuery} from '@tanstack/react-query'
import {useState} from 'react'

import {networkQuery} from '@/features/network/api'
import type {UpdateLine} from '@/features/network/updates'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card, Row, RowList} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {KeyValueList} from '@/shared/ui/KeyValueList'
import {StatusText} from '@/shared/ui/StatusText'

import type {Machine} from './api'
import {agoText, fetchWell} from './health'
import {raises, takesRelease, TIMER, type Offer} from './release'
import {SyncNowDialog, UpdateDialog} from './Tickets'

const t = en.machines
const c = t.docTab

/** "in 6 days", "4 min ago": a time against now, either way. */
const when = (at?: number | null) => {
    if (!at) return null
    const now = Date.now() / 1000
    return at > now ? c.inTime(agoText(now - (at - now), now).replace(' ago', '')) : agoText(at, now)
}

/** Its document, its release, its sync and its backups: read, label by label, the defaults left out. */
export function DocumentTab({
    machine: m,
    offer,
    onSettings,
}: {
    machine: Machine
    offer: Offer | null
    onSettings: () => void
}) {
    const [open, setOpen] = useState<'sync' | 'update' | null>(null)
    return (
        <div className='mp-cols mp-cols--even'>
            <DocumentCard
                machine={m}
                onSync={() => setOpen('sync')}
            />
            <ReleaseCard
                machine={m}
                offer={offer}
                onUpdate={() => setOpen('update')}
            />
            {m.joined && (
                <SyncCard
                    machine={m}
                    onSettings={onSettings}
                />
            )}
            <BackupCard machine={m} />
            {open === 'sync' && (
                <SyncNowDialog
                    machine={m}
                    onClose={() => setOpen(null)}
                />
            )}
            {open === 'update' && offer && (
                <UpdateDialog
                    machine={m}
                    offer={offer}
                    onClose={() => setOpen(null)}
                />
            )}
        </div>
    )
}

function DocumentCard({machine: m, onSync}: {machine: Machine; onSync: () => void}) {
    const s = m.sync
    const serial = m.serial
    const refused = !!(s?.refused && serial && s.refused.serial >= serial)
    const applied = !!(s?.applied && serial && s.applied.serial >= serial)
    // None published yet: a fetch that finds none is what it should find, and the next Publish sends the first.
    const first = !serial && s?.fetch === 'absent'
    const fetchBad = !!s?.fetch && !fetchWell(s.fetch) && !first
    const meta = !serial ? (
        t.doc.none
    ) : refused ? (
        <StatusText
            tone='bad'
            icon
        >
            {c.refused(when(s?.refused?.at) ?? t.doc.unknown)}
        </StatusText>
    ) : applied ? (
        c.applied(when(s?.applied?.at) ?? t.doc.unknown)
    ) : s?.enabled ? (
        <span className='k-status--info'>{t.doc.pending(when(m.published_at) ?? t.doc.unknown)}</span>
    ) : (
        m.document
    )
    const why = s?.refused && [s.refused.why ?? s.refused.step, s.refused.names?.join(', ')].filter(Boolean).join(': ')
    return (
        <Card
            title={t.fields.document}
            meta={meta}
            actions={
                m.joined && (
                    <Button
                        variant='ghost'
                        size='sm'
                        onClick={onSync}
                    >
                        <RefreshCw className='k-icon k-icon--sm' />
                        {c.syncNow}
                    </Button>
                )
            }
        >
            <div className='k-card__body'>
                <KeyValueList
                    items={[
                        refused && {
                            label: c.why,
                            value: <span className='k-status--bad whitespace-normal'>{why || t.doc.noReason}</span>,
                        },
                        first && {label: t.fields.fetch, value: <span className='k-dim'>{c.firstNext}</span>},
                        fetchBad && {
                            label: t.fields.fetch,
                            value: (
                                <StatusText
                                    tone='warn'
                                    icon
                                >
                                    {s?.fetch_at ? `${s.fetch} · ${agoText(s.fetch_at)}` : s?.fetch}
                                </StatusText>
                            ),
                        },
                        !!serial && {
                            label: c.serial,
                            value: (
                                <>
                                    <Code value={String(serial)} />
                                    {refused && s?.applied && (
                                        <span className='k-muted'>
                                            {' '}
                                            · {c.lastApplied(s.applied.serial, when(s.applied.at) ?? t.doc.unknown)}
                                        </span>
                                    )}
                                </>
                            ),
                        },
                        !refused && !!m.published_at && {label: t.fields.published, value: when(m.published_at)},
                        !refused && applied && !!s?.applied?.at && {label: t.fields.applied, value: when(s.applied.at)},
                        !fetchBad &&
                            !!s?.fetch_at && {
                                label: t.fields.fetch,
                                value: (
                                    <>
                                        {agoText(s.fetch_at)}
                                        {s.interval && <span className='k-muted'> · {c.every(s.interval)}</span>}
                                    </>
                                ),
                            },
                        !refused &&
                            !!m.expires_at && {
                                label: t.fields.expires,
                                value: (
                                    <>
                                        {when(m.expires_at)} <span className='k-muted'>· {c.renewed}</span>
                                    </>
                                ),
                            },
                        !!s?.pending?.length && {
                            label: s.release?.version ? c.waitsFor(s.release.version) : t.fields.pending,
                            value: <span className='k-mono'>{s.pending.join(', ')}</span>,
                        },
                    ]}
                />
            </div>
        </Card>
    )
}

function ReleaseCard({machine: m, offer, onUpdate}: {machine: Machine; offer: Offer | null; onUpdate: () => void}) {
    const rel = m.sync?.release
    const op = m.operation
    const timer = TIMER[m.kind]
    const own = m.settings.kind !== 'client' ? m.settings.release : null
    // Its kind's release named in the draft: the next Publish names it in its document, which stops its timer.
    const named =
        !!useQuery(networkQuery).data?.[`${m.kind as UpdateLine}_release`] &&
        takesRelease(m.morzer) &&
        m.sync?.enabled !== false
    return (
        <Card
            title={t.fields.release}
            meta={[m.release, m.morzer && t.page.tiles.morzer(m.morzer)].filter(Boolean).join(' · ') || undefined}
            actions={
                offer && (
                    <Button
                        size='sm'
                        onClick={onUpdate}
                    >
                        <CircleArrowUp className='k-icon k-icon--sm' />
                        {c.updateTo(offer.version)}
                    </Button>
                )
            }
        >
            <div className='k-card__body'>
                <KeyValueList
                    items={[
                        offer && {
                            label: offer.from === 'staged' ? t.fields.staged : c.newest,
                            value: (
                                <>
                                    {offer.version}{' '}
                                    {raises(m, offer) ? (
                                        <span className='k-muted'>· {c.generation}</span>
                                    ) : (
                                        offer.rollbackSafe != null && (
                                            <span className='k-muted'>
                                                · {offer.rollbackSafe ? c.safe : c.leftForYou}
                                            </span>
                                        )
                                    )}
                                </>
                            ),
                        },
                        rel?.hold
                            ? {label: c.byItself, value: c.held(m.release ?? '')}
                            : rel?.state === 'refused'
                              ? {
                                    label: c.byItself,
                                    value: (
                                        <span className='k-status--warn'>
                                            {rel.why === 'not-allowed' ? t.notAllowed : (rel.why ?? rel.state)}
                                        </span>
                                    ),
                                }
                              : // A named release, its own or its kind's, leaves its timer nothing to install.
                                !!timer &&
                                m.joined &&
                                !own &&
                                !rel?.version && {label: c.byItself, value: c.nightly(timer, named)},
                        !!own && {label: t.fields.managed, value: own},
                        !!op?.kind && {
                            label: t.fields.operation,
                            value: (
                                <>
                                    {op.kind} {op.outcome}
                                    {op.at && <span className='k-muted'> · {agoText(op.at)}</span>}
                                </>
                            ),
                        },
                        !!m.drift && {
                            label: t.fields.drift,
                            value: <span className='k-status--warn'>{t.drift(m.drift)}</span>,
                        },
                    ]}
                />
            </div>
        </Card>
    )
}

function SyncCard({machine: m, onSettings}: {machine: Machine; onSettings: () => void}) {
    const s = m.sync
    const tunnel = m.settings.kind === 'relay' && !!m.settings.sync_tunnel
    return (
        <Card
            title={c.sync}
            actions={
                !m.removed && (
                    <Button
                        variant='ghost'
                        size='sm'
                        onClick={onSettings}
                    >
                        {c.change}
                    </Button>
                )
            }
        >
            <RowList>
                {!s?.enabled ? (
                    <Row
                        icon={RefreshCw}
                        title={c.off}
                        meta={c.offMeta}
                    />
                ) : (
                    <>
                        {m.kind === 'relay' && (
                            <Row
                                icon={Route}
                                title={tunnel ? c.throughTunnel : c.direct}
                                meta={tunnel ? c.throughTunnelMeta : c.directMeta}
                            />
                        )}
                        <Row
                            icon={Clock}
                            title={s.interval ? c.everyTitle(s.interval) : c.defaultEvery}
                            meta={s.interval ? c.ownInterval : c.defaultMeta}
                        />
                    </>
                )}
            </RowList>
        </Card>
    )
}

function BackupCard({machine: m}: {machine: Machine}) {
    const b = m.backup
    return (
        <Card
            title={c.backups}
            meta={b?.last_at ? c.backupMeta(agoText(b.last_at), b.targets ?? null) : undefined}
        >
            <div className='k-card__body'>
                <KeyValueList
                    items={[
                        !!b?.problem && {
                            label: t.fields.problem,
                            value: <span className='k-status--warn'>{b.problem}</span>,
                        },
                        !!m.folder && {
                            label: c.folder,
                            value: (
                                <>
                                    <Code value={`backups/${m.folder}/`} />
                                    {m.host ? (
                                        <span className='k-hint block'>{c.folderHost(m.host)}</span>
                                    ) : (
                                        m.folder !== m.name && (
                                            <span className='k-hint block'>{c.folderKept(m.folder)}</span>
                                        )
                                    )}
                                </>
                            ),
                        },
                        !!m.seen_at && {label: t.fields.seen, value: agoText(m.seen_at)},
                        !!m.facts_at && {label: t.fields.factsAt, value: agoText(m.facts_at)},
                        // Pushed with its last backup is the default; an older push says the targets lag.
                        !!b?.pushed_at &&
                            !!b.last_at &&
                            b.pushed_at < b.last_at - 3600 && {
                                label: t.fields.pushed,
                                value: <span className='k-status--warn'>{agoText(b.pushed_at)}</span>,
                            },
                        m.own_credentials && {label: t.fields.credential, value: t.own},
                    ]}
                />
            </div>
        </Card>
    )
}
