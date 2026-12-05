import {cn} from '@morze/ui'
import {useQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {CircleX, Clock, Eye, Globe, Info, RadioTower, Server, TriangleAlert} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {networkQuery} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {useSlow} from '@/shared/slow'
import {Button, buttonClass} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'
import {EmptyState, Skeleton} from '@/shared/ui/EmptyState'
import {GroupChain, type ChainLink, type ChainNode} from '@/shared/ui/GroupChain'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'
import {Sparkline} from '@/shared/ui/Sparkline'
import {Tag} from '@/shared/ui/StatusText'
import {Tip} from '@/shared/ui/Tip'

import {machinesQuery, type Reading} from './api'
import {agoText} from './health'
import {byPath} from './history'
import {axis, entryOf, latencyQuery, segments, standsOut, type At, type Split} from './latency'
import {and} from './MachinePage'
import {cell} from './Overview'

const L = en.machines.latency
const T = L.tips
const SEG_CLASS = {hop: 'li-seg--hop', leg: 'li-seg--leg', up: 'li-seg--up', rest: 'li-seg--rt'} as const

/** A tip's text with its lead in bold where it says how the figure was got: "Measured by …:", "About …:", "Assumed:". */
function lead(text: string, by?: string | false | null): ReactNode {
    const i = /^(Measured|About|Assumed)/.test(text) ? text.indexOf(': ') : -1
    return (
        <>
            {i > 0 ? (
                <>
                    <b className='font-medium'>{text.slice(0, i + 1)}</b>
                    {text.slice(i + 1)}
                </>
            ) : (
                text
            )}
            {by && <span className='li-tip__by'>{by}</span>}
        </>
    )
}

const Ms = ({ms}: {ms: number}) => (
    <>
        {ms}
        <span className='k-unit'>ms</span>
    </>
)

/**
 * Where the time goes, for one canary, one target and one path: the round trip split into the way to the entry, the
 * relay's leg and the upstream line, the new connection into setup, the site's TLS and the request, and what stands
 * out. Read only, on demand; it closes back to where it opened.
 */
export function LatencyDialog({at, onClose}: {at: At; onClose: () => void}) {
    const [path, setPath] = useState(at.path)
    const all = useQuery(machinesQuery).data
    const slow = useSlow()(at.canary, at.target)
    const [name = at.target, group = ''] = at.target.split('@')
    const reading = all?.find((m) => m.name === at.canary)?.readings?.[at.target]
    const c = reading && cell(reading, path)
    const ready = c?.state === 'through' && c.ms != null
    const q = useQuery({...latencyQuery({...at, path}), enabled: ready})
    const v = ready && q.data?.path === path ? q.data : undefined
    const go = v?.why?.includes('server_old') && v.server ? v.server : at.canary
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && onClose()}
            size='lg'
            className='li-dialog'
            title={L.title}
            description={
                <>
                    {[at.canary, name, v?.relay && v.server].filter(Boolean).join(' → ')}
                    <span className='k-sep'>·</span>
                    {group}
                    {v?.read_at != null && (
                        <>
                            <span className='k-sep'>·</span>
                            <ReadAt v={v} />
                        </>
                    )}
                </>
            }
            note={L.note}
            footer={
                <>
                    <Link
                        to='/machines/$name'
                        params={{name: go}}
                        className={buttonClass({variant: 'ghost'})}
                        onClick={onClose}
                    >
                        {L.openMachine(go)}
                    </Link>
                    <Button onClick={onClose}>{en.kit.close}</Button>
                </>
            }
        >
            {reading && (
                <PathSwitch
                    reading={reading}
                    path={path}
                    slow={slow}
                    onChange={setPath}
                />
            )}
            {reading && c && (!ready || q.isError) ? (
                <NoTime
                    reading={reading}
                    path={path}
                    target={name}
                />
            ) : v ? (
                <Breakdown
                    v={v}
                    slow={slow}
                />
            ) : (
                <Skeleton className='h-64 w-full' />
            )}
        </DialogFrame>
    )
}

/** When each figure was reported: the canary's reading, the relay's leg, the server's line. */
function ReadAt({v}: {v: Split}) {
    const legAt = v.relay && v.leg_at != null ? L.legAt(v.relay, agoText(v.leg_at)) : null
    const upAt = v.server && v.upstream_at != null ? L.upAt(v.server, agoText(v.upstream_at)) : null
    const read = agoText(v.read_at ?? 0)
    return <Tip content={L.readTip(v.canary, read, legAt, upAt)}>{L.read(read)}</Tip>
}

/** Every path the reading tried, with its round trip; a blocked or frozen one marked, to see its cause. */
function PathSwitch({
    reading,
    path,
    slow,
    onChange,
}: {
    reading: Reading
    path: string
    slow: number
    onChange: (path: string) => void
}) {
    const paths = Object.keys(reading.paths ?? {}).sort(byPath)
    return (
        <div className='li-top'>
            <span className='li-top__label'>{L.path}</span>
            <SegmentedControl
                aria-label={L.path}
                value={path}
                onChange={onChange}
                options={paths.map((p) => {
                    const c = cell(reading, p)
                    const off = c.state === 'blocked' || c.state === 'frozen'
                    return {
                        value: p,
                        label: (
                            <>
                                {off && (
                                    <span className='li-seg-x'>
                                        <CircleX className='k-icon k-icon--sm' />
                                    </span>
                                )}
                                {p}
                                {!off && c.ms != null && (
                                    <>
                                        {' '}
                                        <span className={cn('k-seg__count', c.ms > slow && 'li-count--warn')}>
                                            {Math.round(c.ms)}
                                        </span>
                                    </>
                                )}
                            </>
                        ),
                    }
                })}
            />
        </div>
    )
}

/** A path with no time to split: blocked, frozen, or through with no round trip; its cause in place of the bars. */
function NoTime({reading: r, path, target}: {reading: Reading; path: string; target: string}) {
    const c = cell(r, path)
    const others = Object.entries(r.paths ?? {})
        .filter(([p, ok]) => ok && p !== path)
        .map(([p]) => p)
        .sort(byPath)
    const still = others.length ? ` ${en.topology.stillThrough(and(others) ?? '')}` : ''
    if (c.state === 'through')
        return (
            <EmptyState
                className='li-empty'
                title={L.noRoundTrip(path)}
            >
                {L.noRoundTripText}
            </EmptyState>
        )
    const cause =
        c.state === 'frozen'
            ? `${(c.note ?? '').charAt(0).toUpperCase()}${(c.note ?? '').slice(1)}.`
            : path === 'reality' && r.blocked_by
              ? (en.topology.blockedBy[r.blocked_by]?.(target) ?? '')
              : `${en.machines.matrix.failedOnce(path)}.`
    return (
        <EmptyState
            className='li-empty'
            title={c.state === 'frozen' ? L.frozen(path) : L.blocked(path)}
        >
            {cause}
            {still}
        </EmptyState>
    )
}

function Breakdown({v, slow}: {v: Split; slow: number}) {
    const own = !!useQuery(networkQuery).data?.slow_lines?.[v.canary]?.[v.target]
    const why = v.why ?? []
    const split = !why.length
    const server = v.server ?? v.target
    const entry = entryOf(v)
    const rel = (r?: string | null) => r ?? L.before
    const merged = !!v.relay && !v.leg && !!v.hop
    const s = v.series ?? {}
    // How far apart the figures a derived part is made of were reported.
    const ats = [v.read_at, v.relay ? v.leg_at : null, v.upstream_at].filter((n): n is number => n != null)
    const apart =
        ats.length > 1 && T.apart(ats.length, Math.max(1, Math.ceil((Math.max(...ats) - Math.min(...ats)) / 60)))
    const whyTip = why
        .map((w) =>
            w === 'no_server'
                ? T.why.no_server(v.relay ?? v.target, v.group)
                : w === 'canary_old'
                  ? T.why.canary_old(v.canary, rel(v.canary_release))
                  : w === 'line_down'
                    ? T.why.line_down(v.line ?? '')
                    : T.why[w](server),
        )
        .join(' ')
    const up = v.upstream?.ms ?? 0
    const hopTip =
        v.hop &&
        (v.hop.how === 'measured'
            ? lead(T.hopMeasured(v.canary, entry))
            : v.hop.below
              ? lead(T.hopBelow(v.latency, v.leg?.ms ?? null, up))
              : merged
                ? lead(T.hopToServer(v.hop.ms, v.latency, up, v.relay ?? '', server, v.canary), apart)
                : lead(T.hopDerived(v.hop.ms, v.latency, v.leg?.ms ?? null, up, v.canary, entry), apart))
    const carried =
        v.carried === 'reported'
            ? T.carriedReported(v.relay ?? '', server)
            : v.carried === 'assumed'
              ? T.carriedAssumed(v.relay ?? '', server)
              : null
    const legTip =
        v.leg &&
        (v.leg.how === 'derived'
            ? lead(T.legDerived(v.leg.ms, v.latency, v.hop?.ms ?? 0, up, v.relay ?? '', server), apart)
            : lead(T.legMeasured(v.relay ?? '', server), carried))
    const lineNote = v.line_range
        ? T.lineBalance(server, v.line_range[0], v.line_range[1])
        : !v.line_sure && v.line
          ? T.lineAssumed(v.line, server)
          : null
    const upTip = lead(v.https ? T.upHttps(server) : T.upMeasured(server, v.line ?? 'its lines'), lineNote)
    const via = [v.relay, v.server].filter(Boolean).join(' and ') || v.target
    const since =
        v.down_since != null
            ? new Date(v.down_since * 1000).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})
            : null
    const lines = standsOut(v, slow, since)

    // The chain: canary, the relay, the server, the site, each link its figure.
    const nodes: ChainNode[] = [
        {
            icon: Eye,
            name: v.canary,
            fig: why.includes('canary_old')
                ? L.withRelease(L.kinds.canary ?? '', rel(v.canary_release))
                : L.kinds.canary,
        },
    ]
    const links: ChainLink[] = []
    const hopLabel = v.hop
        ? merged
            ? L.toServer(server, v.hop.ms)
            : v.hop.how === 'derived'
              ? L.about(v.hop.ms)
              : L.ms(v.hop.ms)
        : L.notSplit
    if (v.relay) {
        nodes.push({icon: RadioTower, name: v.relay, fig: L.kinds.relay})
        links.push({label: hopLabel})
    }
    if (v.server) {
        nodes.push({
            icon: Server,
            name: v.server,
            fig: v.https ? L.withRelease(L.kinds.server ?? '', rel(v.server_release)) : L.kinds.server,
        })
        links.push({
            label: !v.relay
                ? hopLabel
                : v.leg
                  ? v.leg.how === 'derived'
                      ? L.about(v.leg.ms)
                      : L.ms(v.leg.ms)
                  : merged
                    ? undefined
                    : L.notReported,
        })
    }
    nodes.push({icon: Globe, name: L.site, fig: L.siteFig})
    links.push(
        v.upstream
            ? {label: v.https ? L.httpsMs(up) : v.line ? L.lineMs(up, v.line) : L.anyLine(up)}
            : why.includes('line_down') && v.line
              ? {label: L.lineDown(v.line), tone: 'bad'}
              : {},
    )

    // The bars, on one scale: the round trip by its parts, the new connection by its round trips.
    const segs = segments(v).filter((x) => x.ms > 0)
    const sum = Math.max(
        v.latency,
        segs.reduce((n, x) => n + x.ms, 0),
    )
    const {domain, ticks} = axis(Math.max(v.first ?? 0, v.latency, slow, v.direct ?? 0))
    const at = (ms: number) => `${(ms / domain) * 100}%`
    const share = (ms: number, of: number) => `${(ms / of) * 100}%`
    const setup = v.setup ?? 0
    const whole = Math.max(v.first ?? 0, setup + 2 * v.latency)
    const segLabel = (x: (typeof segs)[number]) =>
        x.kind === 'rest' ? (
            <Tip content={T.rest(x.ms)}>{L.aboutNumber(x.ms)}</Tip>
        ) : x.kind === 'hop' && merged ? (
            L.toServer(server, x.ms)
        ) : x.about ? (
            L.aboutNumber(x.ms)
        ) : (
            x.ms
        )

    // The parts, each with its last day.
    const parts = [
        {key: 'rt', sw: 'rt', head: L.day, ms: v.latency, about: false, values: s.latency, foot: L.own(v.canary)},
        v.hop && {
            key: 'hop',
            sw: 'hop',
            head: <Tip content={hopTip}>{merged ? L.toNamed(server) : L.toEntry}</Tip>,
            ms: v.hop.ms,
            about: v.hop.how === 'derived',
            values: s.hop,
        },
        v.leg && {
            key: 'leg',
            sw: 'leg',
            head: <Tip content={legTip}>{L.leg}</Tip>,
            ms: v.leg.ms,
            about: v.leg.how === 'derived',
            values: s.leg,
        },
        v.upstream && {
            key: 'up',
            sw: 'up',
            head: (
                <>
                    <Tip content={upTip}>{L.upstream}</Tip>
                    {v.https && <Tag>{L.https}</Tag>}
                </>
            ),
            ms: v.upstream.ms,
            about: !!v.line_range,
            values: s.upstream,
        },
    ].filter((p) => !!p)

    return (
        <>
            <div className='li-chain'>
                <GroupChain
                    nodes={nodes}
                    links={links}
                />
            </div>

            <div className='li-bars'>
                <div className='li-bars__label'>
                    <span className='li-bars__name'>
                        <Tip content={lead(T.roundTrip(v.canary, via))}>{L.roundTrip}</Tip>
                    </span>
                    <span className={cn('li-bars__fig', v.latency > slow && 'li-bars__fig--warn')}>
                        <Ms ms={v.latency} />
                    </span>
                </div>
                <div className='li-track'>
                    <div
                        className='li-bar'
                        style={{width: at(v.latency)}}
                        role='img'
                        aria-label={
                            split
                                ? L.rtAria(
                                      v.latency,
                                      segs
                                          .map((x) => `${L.segNames[x.kind]} ${x.about ? L.aboutNumber(x.ms) : x.ms}`)
                                          .join(', '),
                                  )
                                : L.rtWhole(v.latency)
                        }
                    >
                        {split ? (
                            segs.map((x) => (
                                <span
                                    key={x.kind}
                                    className={cn('li-seg', SEG_CLASS[x.kind], x.about && 'li-seg--about')}
                                    style={{width: share(x.ms, sum)}}
                                >
                                    {segLabel(x)}
                                </span>
                            ))
                        ) : (
                            <span className='li-seg li-seg--none'>
                                {v.latency} ·&nbsp;<Tip content={whyTip}>{L.notSplit}</Tip>
                            </span>
                        )}
                    </div>
                    <span
                        className='li-mark'
                        style={{left: at(slow)}}
                    >
                        <span className='li-mark__label'>
                            <Tip content={own ? T.slowOwn(v.canary, v.target) : T.slowDefault(v.canary)}>
                                {L.slowLine}
                            </Tip>
                        </span>
                    </span>
                </div>

                <div className='li-bars__label'>
                    <span className='li-bars__name'>
                        <Tip content={lead(T.newConnection(v.canary))}>{L.newConnection}</Tip>
                    </span>
                    {v.first != null ? (
                        <span className='li-bars__fig'>
                            <Ms ms={v.first} />
                        </span>
                    ) : (
                        <span className='li-bars__fig li-part__fig--none'>—</span>
                    )}
                </div>
                {v.first != null ? (
                    <div className='li-track'>
                        <div
                            className='li-bar'
                            style={{width: at(v.first)}}
                            role='img'
                            aria-label={L.newAria(v.first, setup, v.latency)}
                        >
                            {setup > 0 && (
                                <span
                                    className='li-seg li-seg--setup li-seg--about'
                                    style={{width: share(setup, whole)}}
                                >
                                    <Tip content={lead(T.setup(setup, v.first, v.latency))}>{L.setup}</Tip>
                                    &nbsp;{L.aboutNumber(setup)}
                                </span>
                            )}
                            <span
                                className='li-seg li-seg--rt'
                                style={{width: share(v.latency, whole)}}
                            >
                                <Tip content={T.siteTls}>{L.siteTls}</Tip>
                                &nbsp;· {v.latency}
                            </span>
                            <span
                                className='li-seg li-seg--rt'
                                style={{width: share(v.latency, whole)}}
                            >
                                {L.request} · {v.latency}
                            </span>
                        </div>
                        {v.direct != null && (
                            <span
                                className='li-mark li-mark--direct'
                                style={{left: at(v.direct)}}
                            >
                                <span className='li-mark__label'>
                                    <Tip content={lead(T.direct(v.canary))}>{L.direct}</Tip> {v.direct}
                                </span>
                            </span>
                        )}
                    </div>
                ) : (
                    <div className='li-missing'>
                        <Clock className='k-icon k-icon--sm' />
                        <Tip content={T.notMeasured(v.canary, rel(v.canary_release))}>{L.notMeasured}</Tip>
                    </div>
                )}
                <div
                    className='li-axis'
                    aria-hidden
                >
                    {ticks.map((tick, i) => (
                        <span
                            key={tick}
                            className={tick === domain ? 'li-axis__end' : undefined}
                            style={{left: at(tick)}}
                        >
                            {i === ticks.length - 1 ? L.ms(tick) : tick}
                        </span>
                    ))}
                </div>
            </div>

            <div
                className='li-parts'
                style={{gridTemplateColumns: `repeat(${parts.length}, minmax(0, 1fr))`}}
            >
                {parts.map((p) => (
                    <div
                        key={p.key}
                        className='li-part'
                    >
                        <span className='li-part__head'>
                            <span className={cn('li-sw', `li-sw--${p.sw}`, p.about && 'li-sw--about')} />
                            {p.head}
                        </span>
                        <span className='li-part__fig'>
                            {p.about && <span className='li-part__about'>{L.aboutWord}</span>}
                            <Ms ms={p.ms} />
                        </span>
                        <Sparkline values={p.values ?? []} />
                        {p.foot && <span className='li-part__foot'>{p.foot}</span>}
                    </div>
                ))}
            </div>

            {lines.length > 0 && (
                <div className='li-out'>
                    <span className='li-out__title'>{L.stands}</span>
                    {lines.map((l) => {
                        const Icon = l.tone === 'warn' ? TriangleAlert : l.tone === 'clock' ? Clock : Info
                        return (
                            <p
                                key={l.head}
                                className={cn('li-out__line', l.tone === 'warn' && 'li-out__line--warn')}
                            >
                                <Icon className='k-icon' />
                                <span className='li-out__text'>
                                    {l.head}
                                    {l.more && <span> {l.more}</span>}
                                </span>
                            </p>
                        )
                    })}
                </div>
            )}
        </>
    )
}
