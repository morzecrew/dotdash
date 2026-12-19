import type {Rollout} from '@/features/apply/api'
import {channelOf, kindLabel, shownName, type Machine} from '@/features/machines/api'
import {and} from '@/features/machines/MachinePage'
import {ticketWhy, type TicketWhy} from '@/features/machines/release'
import {byVersion, HOURS, newestOf, ownRelease, releases} from '@/features/overview/overview'
import {en} from '@/shared/i18n/en'

import type {NetworkView} from './api'

const n = en.network
const t = n.next

/** Settings › Updates' lines: dotdash's kinds, then the cover apps' and acme-dns's, on dotdash-utils' releases. */
export const DOTDASH = ['server', 'relay', 'canary'] as const
export const UTILS = ['app', 'utility'] as const
export const LINES = [...DOTDASH, ...UTILS]
export type UpdateLine = (typeof LINES)[number]

/** Who moves a line: each machine's timer, the manager, nobody, or a release Update now named to stay on. */
export type Way = 'nightly' | 'through' | 'stay' | 'pin'

/**
 * Who moves a line, as the draft has it, and the release it names: Update now's newest on a Nightly line, a one-off
 * the manager clears once each machine runs it (Network.once), reads Nightly.
 */
export function wayOf(network: NetworkView, line: UpdateLine): {way: Way; named: string | null; once: boolean} {
    const named = network[`${line}_release`] ?? null
    const version = named === 'hold' ? null : named
    if (network.through?.includes(line)) return {way: 'through', named: version, once: false}
    if (named === 'hold') return {way: 'stay', named: null, once: false}
    const once = !!version && !!network.once?.includes(line)
    return {way: !version || once ? 'nightly' : 'pin', named: version, once}
}

/** A line's machines: those that follow it, those with a release of their own, and its channel's newest. */
export function lineOf(network: NetworkView, machines: Machine[], line: UpdateLine) {
    const mine = machines.filter((m) => m.kind === line)
    return {
        line,
        mine,
        follow: mine.filter((m) => ownRelease(m) === null),
        own: mine.filter((m) => ownRelease(m) !== null),
        out: newestOf(network, line),
        ...wayOf(network, line),
    }
}

/** The newest a machine's own channel offers: a cover app's, its product's. */
const outOf = (network: NetworkView, m: Machine) => newestOf(network, channelOf(m))

/** The releases out that machines on Nightly or through the manager run older than, dotdash's first. */
export function behindOf(network: NetworkView, machines: Machine[]): string[] {
    const out = LINES.flatMap((line) => {
        const {follow, way} = lineOf(network, machines, line)
        if (way === 'stay' || way === 'pin') return []
        return follow.flatMap((m) => {
            const v = outOf(network, m)
            return m.joined && m.release && v && byVersion(m.release, v) < 0 ? [v] : []
        })
    })
    return [...new Set(out)]
}

export type NextRow = {
    key: string
    line: UpdateLine
    /** Under way, at the line's hour, waiting in the draft for Publish, waiting for you, or set aside: the rows' order. */
    when: 'now' | 'at' | 'draft' | 'ticket' | 'aside'
    /** The line's hour, UTC, when it acts at it. */
    at?: string
    /** A release going out in waves: the Overview shows its WavesRow in place of this. */
    wave?: boolean
    title: string
    meta: string
    /** The machine whose update takes a ticket, and the release. */
    ticket?: {machine: Machine; version: string}
    /** The release Not now on Apply set aside, which Draft it puts back in the draft. */
    aside?: string
}

/** Lines with nothing to do, as the Next card's foot says them: one that stays, or every line up to date. */
export type Quiet = {text: string; current: boolean}

export type Next = {held: boolean; rows: NextRow[]; quiet: Quiet[]; behind: string[]}

const ORDER = {now: 0, at: 1, draft: 2, ticket: 3, aside: 4}
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/** How many waves the manager's rollout takes for movers (app/rollout.py waves): a server of each group, half the relays. */
function wavesOf(line: UpdateLine, movers: Machine[]) {
    if (movers.length < 2) return 1
    if (line === 'relay') return 2
    if (line !== 'server') return 1
    const groups = new Map<string, number>()
    for (const m of movers) groups.set(m.groups[0] ?? '', (groups.get(m.groups[0] ?? '') ?? 0) + 1)
    return Math.max(...groups.values())
}

/**
 * What happens next on each line, the one sentence a line shows (Settings › Updates' Next card and the Overview's
 * Updates card): when it acts and at what hour, what waits in the draft or for a ticket, and the lines with nothing
 * to do. Built from what is out, who moves each line, what its machines run, Hold and auto-apply; compact, the
 * Overview's shorter words.
 */
export function nextOf(
    network: NetworkView,
    machines: Machine[],
    rollout: Rollout | null,
    {compact = false, now = Date.now() / 1000}: {compact?: boolean; now?: number} = {},
): Next {
    const behind = behindOf(network, machines)
    if (network.hold_updates) return {held: true, rows: [], quiet: [], behind}
    const rows: NextRow[] = []
    const quiet: Quiet[] = []
    const current: UpdateLine[] = []
    for (const line of LINES) {
        const {follow, out, way, named, once} = lineOf(network, machines, line)
        const known = follow.filter((m) => m.joined && m.release)
        const target = way === 'stay' ? null : way === 'pin' ? named : out
        if (!known.length || (way !== 'stay' && !target)) continue
        const one = line === 'utility'
        const word = compact ? n.lineWord[line] : n.kindRelease[line]
        const runs = [...new Set(known.map((m) => m.release ?? ''))].sort((a, b) => byVersion(b, a)).join(', ')
        const behindOn = (m: Machine) =>
            !!target && m.release !== target && (way === 'pin' || byVersion(m.release ?? '', target) < 0)
        const late = known.filter(behindOn)
        if (!target || !late.length) {
            if (way !== 'stay' && way !== 'pin') current.push(line)
            else
                quiet.push({
                    current: false,
                    text: compact ? t.staysShort(word, one) : t.stays(word, one, target ?? runs),
                })
            continue
        }
        // Set aside with Not now on Apply, and not named again since: the manager neither drafts nor sends it, so
        // nothing else happens on the line, but a rollout of an older release, whose waves it shows.
        const rolling = !!rollout && known.some((m) => m.name in rollout.to)
        if (way === 'through' && named !== target && network.set_aside?.[line] === target && !rolling) {
            const meta = t.setAside(target)
            rows.push({key: `${line}:aside`, line, when: 'aside', title: n.kindRelease[line], meta, aside: target})
            continue
        }
        // The document names it (Update now's, a pin, the manager's): every reason a ticket takes counts. Else each
        // machine's own timer installs it, but one that needs you there, which its timer only stages.
        const byDocument = way !== 'nightly' || once
        const whyOf = (m: Machine): TicketWhy | null => {
            const r = network.channels?.[channelOf(m)]?.newest
            const offer =
                r?.version === target
                    ? {
                          version: target,
                          from: 'channel' as const,
                          rollbackSafe: r.rollback_safe,
                          unattended: r.unattended,
                          produces: r.database_schema_produces,
                      }
                    : {version: target, from: 'channel' as const, rollbackSafe: null}
            const why = ticketWhy(m, offer, false)
            return byDocument || why === 'needsYou' || why === 'generation' ? why : null
        }
        const tickets = late.filter((m) => whyOf(m))
        const movers = late.filter((m) => !whyOf(m))
        const names = movers.length > 3 ? t.many(movers.length, n.lineWord[line]) : movers.map(shownName).join(', ')
        const row = (when: NextRow['when'], meta: string, extra: Partial<NextRow> = {}) =>
            rows.push({key: `${line}:${when}`, line, when, title: n.kindRelease[line], meta, ...extra})
        const waving = rollout && known.filter((m) => m.name in rollout.to)
        if (rollout && waving?.length) {
            // One rollout carries every kind, a wave after another: each line names its own waves, and its machines
            // still to come the wave they wait for, not the rollout's wave on every line.
            const now = rollout.wave + 1
            const waveOf = (m: Machine) => rollout.waves.findIndex((w) => w.includes(m.name)) + 1
            const mine = waving.map(waveOf).sort((a, b) => a - b)
            const on = waving.filter((m) => waveOf(m) <= now).map(shownName)
            const rest = waving.filter((m) => waveOf(m) > now)
            const after = Math.min(...rest.map(waveOf)) - 1
            // Paused holds back the waves still to come: said only on a line with machines in them.
            const head = t.wave(
                mine[0] || now,
                mine.at(-1) || now,
                rollout.waves.length,
                !!rollout.paused && rest.length > 0,
            )
            const parts = [
                on.length && t.waveOn(on.join(', '), target),
                rest.length && t.waveAfter(rest.map(shownName).join(', '), after),
            ]
            row('now', `${head} · ${parts.filter(Boolean).join(', ')}`, {wave: true})
        } else if (movers.length && way === 'nightly' && !once)
            row('at', t.install(names, movers.length === 1, target), {at: HOURS[line]})
        else if (movers.length && way === 'nightly')
            row('now', network.auto_apply ? t.installing(target) : t.installingDraft(target))
        else if (movers.length && way === 'pin') row('now', t.installingPin(target))
        else if (movers.length && !network.auto_apply) row('draft', t.drafted(target))
        else if (movers.length && named && byVersion(named, target) >= 0) row('now', t.installing(target))
        else if (movers.length) {
            const waves = wavesOf(line, movers)
            row('at', compact ? t.sendsShort(target, waves) : t.sends(target, names, waves), {at: HOURS[line]})
        }
        for (const m of tickets) {
            const why = whyOf(m)
            const meta =
                why === 'needsYou'
                    ? way === 'through'
                        ? (compact ? t.afterPublishShort : t.afterPublish)(target)
                        : (compact ? t.byTicketShort : t.byTicket)(target)
                    : en.machine.updating.because[why ?? 'needsYou'](target, m.morzer ?? null)
            rows.push({
                key: `${line}:ticket:${m.name}`,
                line,
                when: 'ticket',
                title: t.needsYou(compact && m.kind === 'app' ? kindLabel(m) : shownName(m)),
                meta,
                ticket: {machine: m, version: target},
            })
        }
    }
    // The lines up to date, said once after those that stay: "servers, relays and Acme up to date".
    const words = and(current.map((line) => n.lineWord[line]))
    if (words) {
        const one = current.length === 1 && current[0] === 'utility'
        const text = compact ? t.currentShort(words) : t.current(words.charAt(0).toUpperCase() + words.slice(1), one)
        quiet.push({current: true, text})
    }
    // In time order: what is under way, then each hour as it comes next, then what waits on you.
    const clock = Math.floor(now / 60) % 1440
    const until = (r: NextRow) => (r.at ? (minutes(r.at) - clock + 1440) % 1440 : 0)
    rows.sort((a, b) => ORDER[a.when] - ORDER[b.when] || until(a) - until(b))
    return {held: false, rows, quiet, behind}
}

/**
 * Next's foot: how many rows the card leaves out, then the lines with nothing to do; while nothing else happens (busy
 * false), those staying alone, as the card's Up to date says the rest.
 */
export function footOf(next: Next, {hidden = [] as NextRow[], busy = next.rows.length > 0} = {}) {
    if (next.held) return ''
    const said = [
        hidden.length > 0 &&
            t.more(
                hidden.length,
                hidden.every((r) => !!r.at),
            ),
        ...next.quiet.filter((q) => busy || !q.current).map((q) => q.text),
    ]
        .filter(Boolean)
        .join(' · ')
    return said.charAt(0).toUpperCase() + said.slice(1)
}

/** The Overview's first rows of Next, three: two of what happens and what waits for you, or three of either. */
const FIRST = 3

/** The rows the Overview shows of Next, but a wave's (its WavesRow stands in), and its foot. */
export function firstOf(next: Next, waves: boolean) {
    const rows = next.rows.filter((r) => !r.wave)
    const acts = rows.filter((r) => !r.ticket)
    const asks = rows.filter((r) => r.ticket)
    const shown = [...acts.slice(0, asks.length ? FIRST - 1 : FIRST), ...asks].slice(0, FIRST)
    const hidden = rows.filter((r) => !shown.includes(r))
    return {shown, foot: footOf(next, {hidden, busy: rows.length > 0 || waves})}
}

/** The releases every line's channel offers, dotdash's then dotdash-utils', as "dotdash 0.33.0". */
export function releasesOut(network: NetworkView, machines: Machine[]) {
    return [
        ['dotdash', DOTDASH],
        ['dotdash-utils', UTILS],
    ].flatMap(([product, lines]) => {
        const v = newest(network, machines, lines as readonly UpdateLine[])
        return v ? [t.release(product as string, v)] : []
    })
}

/** The newest of lines' channels, of the lines with machines. */
export function newest(network: NetworkView, machines: Machine[], lines: readonly UpdateLine[]) {
    return (
        lines
            .filter((line) => machines.some((m) => m.kind === line))
            .map((line) => newestOf(network, line))
            .filter((v): v is string => !!v)
            .sort(byVersion)
            .at(-1) ?? null
    )
}

/** A line's row in the Lines card: who moves it, what its machines run, and who keeps their own. */
export function lineMeta(network: NetworkView, machines: Machine[], line: UpdateLine) {
    const {follow, own, way, named} = lineOf(network, machines, line)
    const word = way === 'pin' ? n.pinned(named ?? '') : n[way]
    const runs = releases(follow)
        .map(([v, count]) => en.network.lines.on(count, v))
        .join(', ')
    const keeps = own.length ? en.network.lines.keeps(own.map(shownName).join(', '), own.length === 1) : null
    return [word, runs, keeps].filter(Boolean).join(' · ')
}
