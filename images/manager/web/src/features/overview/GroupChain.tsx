// The Overview's own chain: relays bracketed into their server, then upstreams, each node a link and toned by its
// machine. shared/ui GroupChain is the plain left-to-right one the Groups tab draws.
import {Link} from '@tanstack/react-router'
import {Globe, RadioTower, Server, Smartphone, type LucideIcon} from 'lucide-react'
import type {CSSProperties, ReactNode} from 'react'

import type {Group} from '@/features/devices/api'
import type {Machine} from '@/features/machines/api'
import {busyWord, verdict} from '@/features/machines/health'
import {cdnNamer, pathLabel} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'
import {Tip} from '@/shared/ui/Tip'

const t = en.overview

type Tone = 'warn' | 'bad' | 'info' | undefined
const toneOf = (m: Machine | undefined): Tone => {
    const v = m && verdict(m)
    return v === 'busy' ? 'info' : v === 'warn' || v === 'bad' ? v : undefined
}
/** A machine's first problem, for its node's line when it is the one at fault; mid-update, that. */
const fault = (m: Machine) => m.problems?.[0] ?? m.warnings?.[0] ?? busyWord(m) ?? m.health
/** Its paths the canaries last found failing: neither through nor turned off. */
const failing = (m: Machine) =>
    Object.entries(m.paths ?? {}).flatMap(([path, state]) => (state === 'ok' || state === 'off' ? [] : [path]))

function Node({
    icon: Icon,
    name,
    kind,
    fig,
    tone,
    className,
    style,
}: {
    icon: LucideIcon
    name: string
    /** "relay · ": before a calm figure, dropped in a narrow card. */
    kind?: string
    fig: ReactNode
    tone?: Tone
    className: string
    style?: CSSProperties
}) {
    const inner = (
        <>
            <span className={tone ? `k-chain__glyph k-chain__glyph--${tone}` : 'k-chain__glyph'}>
                <Icon className='k-icon' />
            </span>
            <span className='k-chain__text'>
                <span className='k-chain__name'>{name}</span>
                <span className={tone ? `k-chain__fig k-status--${tone}` : 'k-chain__fig'}>
                    {kind && <span className='ov-chain__kind'>{kind}</span>}
                    {fig}
                </span>
            </span>
        </>
    )
    return (
        <Link
            to='/machines/$name'
            params={{name}}
            className={`k-chain__node ${className}`}
            style={style}
        >
            {inner}
        </Link>
    )
}

function Leg({label, className, style}: {label?: ReactNode; className: string; style?: CSSProperties}) {
    return (
        <div
            className={`k-chain__link ${className}`}
            style={style}
        >
            <span className='k-chain__label'>{label}</span>
            <span className='k-chain__line' />
        </div>
    )
}

/** A group's way out: its relays (or its devices, straight in), a bracket into its server, then its upstreams. */
export function GroupChain({group, machines}: {group: Group; machines: Machine[]}) {
    const byName = (name: string) => machines.find((m) => m.name === name)
    const server = byName(group.servers[0] ?? '')
    const relays = group.relays.map(byName).filter((m): m is Machine => !!m)
    const ups = Object.values(server?.server?.upstreams ?? {})
    const alive = ups.filter((u) => u.alive).length
    const delays = ups.flatMap((u) => (u.alive && u.delay_ms != null ? [Math.round(u.delay_ms)] : []))
    const low = Math.min(...delays)
    const high = Math.max(...delays)
    const rows = Math.max(relays.length, 1)
    const exitTone: Tone = ups.length && alive < ups.length ? (alive ? 'warn' : 'bad') : undefined
    return (
        <div
            className={relays.length > 1 ? 'ov-chain ov-chain--many' : 'ov-chain'}
            style={{gridTemplateRows: `repeat(${rows}, auto)`, '--rows': rows} as CSSProperties}
        >
            {relays.length ? (
                relays.map((r, i) => {
                    const link = r.relay?.links.find((l) => l.group === group.name)
                    // A leg's time is keyed by the server's host, as the relay's gateway reaches it.
                    const host = server?.server?.domain
                    const ms = host ? link?.ms?.[host] : undefined
                    const row = {gridRow: i + 1}
                    const broken = failing(r)
                    const tone = toneOf(r) ?? (broken.length ? 'bad' : undefined)
                    return [
                        <Node
                            key={r.name}
                            icon={RadioTower}
                            name={r.name}
                            tone={tone}
                            kind={tone ? undefined : t.chainKind.relay}
                            fig={
                                toneOf(r)
                                    ? fault(r)
                                    : broken.length
                                      ? t.failingFig(
                                            broken.map((p) => pathLabel(p, cdnNamer(machines))).join(', '),
                                            link?.devices ?? 0,
                                        )
                                      : t.relayFig(link?.devices ?? 0)
                            }
                            className=''
                            style={row}
                        />,
                        <Leg
                            key={`${r.name}-leg`}
                            label={ms != null && `${Math.round(ms)} ms`}
                            className=''
                            style={row}
                        />,
                    ]
                })
            ) : (
                <>
                    <div
                        className='k-chain__node'
                        style={{gridRow: 1}}
                    >
                        <span className='k-chain__glyph'>
                            <Smartphone className='k-icon' />
                        </span>
                        <span className='k-chain__text'>
                            <span className='k-chain__name'>{t.groupDevices(group.devices.length)}</span>
                            <span className='k-chain__fig'>{t.straightIn}</span>
                        </span>
                    </div>
                    <Leg
                        className=''
                        style={{gridRow: 1}}
                    />
                </>
            )}
            <span
                className='ov-chain__join'
                aria-hidden='true'
            />
            {server ? (
                <Node
                    icon={Server}
                    name={server.name}
                    tone={toneOf(server)}
                    kind={toneOf(server) ? undefined : t.chainKind.server}
                    fig={toneOf(server) ? fault(server) : t.serverFig(Object.keys(server.paths ?? {}).length)}
                    className='ov-chain__mid ov-chain__server'
                />
            ) : (
                <span className='ov-chain__mid ov-chain__server k-dim'>{t.noServer}</span>
            )}
            <Leg
                label={
                    delays.length > 0 && (
                        <Tip content={en.kit.upstreamDelay}>{`${low === high ? low : `${low}–${high}`} ms`}</Tip>
                    )
                }
                className='ov-chain__mid ov-chain__up'
            />
            <div className='k-chain__node ov-chain__mid ov-chain__exit'>
                <span className={exitTone ? `k-chain__glyph k-chain__glyph--${exitTone}` : 'k-chain__glyph'}>
                    <Globe className='k-icon' />
                </span>
                <span className='k-chain__text'>
                    <span className='k-chain__name'>{ups.length ? t.upstreams(ups.length) : t.directExit}</span>
                    <span className={exitTone ? `k-chain__fig k-status--${exitTone}` : 'k-chain__fig'}>
                        {ups.length ? t.alive(alive, ups.length) : t.fromServer}
                    </span>
                </span>
            </div>
        </div>
    )
}
