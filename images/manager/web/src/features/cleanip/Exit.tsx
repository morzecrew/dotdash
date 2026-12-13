import {cn} from '@morze/ui'
import {Link} from '@tanstack/react-router'
import {ExternalLink, Info, TriangleAlert} from 'lucide-react'

import type {Schemas} from '@/shared/api/client'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Card} from '@/shared/ui/Card'
import {Tip} from '@/shared/ui/Tip'

import {reportUrl} from './api'
import {abuse, exitTitle, facts, figure, FLAGS, flagged, owner, seenAs} from './exit'

type Server = Schemas['ServerNode']
const t = en.exit

/** The exit's page on CleanIP, which needs no key; none for an exit kept from lookups, maybe a server's own address. */
export const CleanIpLink = ({server: s}: {server: Server}) =>
    s.exit && !s.exit_kept ? (
        <a
            className='k-link ex-link'
            href={reportUrl(s.exit)}
            target='_blank'
            rel='noreferrer'
        >
            {en.cleanip.report}
            <ExternalLink className='k-icon k-icon--sm' />
        </a>
    ) : null

/** When the exit was last read: CleanIP's lookup, else the server's own ask. */
export const exitMeta = (s: Server) =>
    s.exit_check ? t.read(ago(s.exit_check.at)) : s.exit_score ? t.askedByServer : undefined

/** The one figure: CleanIP's purity score, else proxycheck's risk, in its tone, the grade in its tooltip. */
export function Score({server, className}: {server: Server; className?: string}) {
    const f = figure(server)
    if (!f) return null
    return (
        <div className={cn('ex-score', className)}>
            <span className='ex-score__label'>
                <Tip content={f.tip}>{f.label}</Tip>
            </span>
            <span className='ex-score__value'>
                <span className={f.tone && `ex-${f.tone}`}>{f.value}</span>
                <span className='k-unit'>{t.of100}</span>
            </span>
        </div>
    )
}

/**
 * What it is seen as: one plain line while no source flags it, the sources in its tooltip; once one does, a table of
 * VPN, proxy, Tor and abuser down, a column per source, amber where one says yes, a dash where it doesn't check.
 */
export function SeenAs({server, compact}: {server: Server; compact?: boolean}) {
    const {sources, words, vpn} = seenAs(server)
    if (!sources.length) return null
    if (!flagged(server).length)
        return (
            <p className={compact ? 'k-t-meta' : 'ex-line'}>
                <span>
                    {sources.length === 1 ? (
                        <>
                            <Tip content={t.sourceTips[sources[0] ?? 'cleanip']}>
                                {t.sourceNames[sources[0] ?? 'cleanip']}
                            </Tip>{' '}
                            {t.cleanOne}
                        </>
                    ) : (
                        <>
                            {t.noneOf}{' '}
                            <Tip content={sources.map((k) => t.sourceTips[k]).join(' ')}>
                                {t.sources(sources.length)}
                            </Tip>{' '}
                            {t.cleanMany}
                        </>
                    )}
                </span>
            </p>
        )
    return (
        <table className={cn('ex-matrix', compact && 'ex-matrix--compact')}>
            <thead>
                <tr>
                    <th scope='col'>
                        <Tip content={t.seenAsTip}>{t.seenAs}</Tip>
                    </th>
                    {sources.map((k) => (
                        <th
                            key={k}
                            scope='col'
                        >
                            <Tip content={t.sourceTips[k]}>{t.sourceNames[k]}</Tip>
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {FLAGS.filter((f) => sources.some((k) => words[k][f] != null)).map((f) => (
                    <tr key={f}>
                        <th scope='row'>
                            {f === 'abuser' ? <Tip content={t.abuserTip}>{t.flags[f]}</Tip> : t.flags[f]}
                        </th>
                        {sources.map((k) => {
                            const w = words[k][f]
                            return (
                                <td
                                    key={k}
                                    className={cn(w && 'ex-yes', w == null && 'ex-na')}
                                >
                                    {w == null ? (
                                        <Tip content={t.na}>—</Tip>
                                    ) : w ? (
                                        f === 'vpn' && k === 'ipapi' && vpn ? (
                                            vpn
                                        ) : (
                                            t.yes
                                        )
                                    ) : (
                                        t.no
                                    )}
                                </td>
                            )
                        })}
                    </tr>
                ))}
            </tbody>
        </table>
    )
}

/** Its network's abuse, ipapi.is's, amber from elevated up. */
export function Abuse({server, compact}: {server: Server; compact?: boolean}) {
    const text = abuse(server)
    if (!text) return null
    return (
        <p className={compact ? 'k-t-meta k-status--warn' : 'ex-line ex-line--warn'}>
            {!compact && <TriangleAlert className='k-icon k-icon--sm' />}
            <span>
                <Tip content={t.abuseTip}>{text}</Tip>
            </span>
        </p>
    )
}

/** Why the exit is kept from lookups; else, while neither source has read it, where the keys go. */
export function NoKeys({server: s, compact}: {server: Server; compact?: boolean}) {
    if (!s.exit_kept && (s.exit_check || s.exit_ipapi)) return null
    return (
        <p className={compact ? 'k-t-meta' : 'ex-line'}>
            {!compact && <Info className='k-icon k-icon--sm' />}
            {s.exit_kept ? (
                <span>{t.kept[s.exit_kept]}</span>
            ) : (
                <span>
                    {t.noKeys}{' '}
                    <Link
                        className='k-link'
                        to='/settings/advanced'
                    >
                        {t.advanced}
                    </Link>
                    .
                </span>
            )}
        </p>
    )
}

/** Who owns the address, "AS64511 · Example Hosting", and the hostname it reads back, a line each. */
export function Owner({server}: {server: Server}) {
    const who = owner(server)
    if (!who.name && !who.hostname) return null
    return (
        <div className='ex-owner'>
            {who.name && <span>{who.name}</span>}
            {who.hostname && <span className='k-mono'>{who.hostname}</span>}
        </div>
    )
}

/** Looks like, origin and network as terms with their tooltips, each a word. */
export function Facts({server}: {server: Server}) {
    const f = facts(server)
    const items = [
        f.looks && {label: t.looks, tip: t.looksTip, value: f.looks, warn: f.looksWarn},
        f.origin && {label: t.origin, tip: t.originTip, value: f.origin},
        f.network && {label: t.network, tip: t.networkTip, value: f.network},
    ].filter((x) => !!x)
    if (!items.length) return null
    return (
        <dl className='ex-facts'>
            {items.map((x) => (
                <div key={x.label}>
                    <dt>
                        <Tip content={x.tip}>{x.label}</Tip>
                    </dt>
                    <dd className={'warn' in x && x.warn ? 'ex-warn' : undefined}>{x.value}</dd>
                </div>
            ))}
        </dl>
    )
}

/**
 * A server's Exit card: its address and owner, the one figure, three facts, what it is seen as by whom, its network's
 * abuse, and where the keys go while neither is set.
 */
export function ExitCard({server: s}: {server: Server}) {
    if (!s.exit) return null
    return (
        <Card
            title={t.title}
            meta={exitMeta(s)}
            actions={<CleanIpLink server={s} />}
        >
            <div className='ex-hero'>
                <div className='ex-id'>
                    <span className='ex-ip'>{exitTitle(s)}</span>
                    <Owner server={s} />
                </div>
                <Score server={s} />
            </div>
            <Facts server={s} />
            <SeenAs server={s} />
            <Abuse server={s} />
            <NoKeys server={s} />
        </Card>
    )
}
