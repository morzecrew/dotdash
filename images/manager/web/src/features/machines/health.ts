import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'

import type {Machine} from './api'

const t = en.machines

export type Verdict = 'ok' | 'busy' | 'warn' | 'bad' | 'idle'

/** Certificates closer to their end than this are amber, as the design has it. */
export const CERT_WARN = 14

/**
 * One word for a machine, for its dot and the page's counts: bad when burnt, down or its document refused; warn
 * when burnt for some pools alone, stale, waiting for a document, near its certificate's end or its facts unread;
 * busy when its row was written mid-update or the release its document names is on its way (amber, as warn, but
 * nothing for you to do); idle before it joins, and once the draft removed it.
 */
export function verdict(m: Machine): Verdict {
    if (!m.joined || m.removed) return 'idle'
    if (m.burnt || m.down || m.document_state === 'bad') return 'bad'
    if (
        m.relay?.burnt_for?.length ||
        m.stale ||
        (m.document_state === 'pending' && !m.updating) ||
        (m.cert_days ?? CERT_WARN) < CERT_WARN ||
        m.problems?.length
    )
        return 'warn'
    return m.busy || m.updating ? 'busy' : 'ok'
}

/** The operation its row was written during, as its health's word: "Updating", "Restarting"; null when none. */
export const busyWord = (m?: Machine) => (m?.busy ? (t.health.busy[m.busy] ?? t.health.busyOther) : null)

/** Whether its own row has it out: down, gone quiet, or mid-update. */
export const isOut = (m?: Machine) => !!m && (!!m.busy || m.down || !!m.stale)

/**
 * The servers a relay's leg to a group waits for: the group's, while the leg is down and every one of them is itself
 * out (isOut), as a leg to a server that is down or updating says nothing of the relay. Else none.
 */
export function waitsFor(link: {group: string; state: string}, all: Iterable<Machine>): string[] {
    if (link.state !== 'down') return []
    const servers = [...all].filter((m) => m.server?.group === link.group)
    return servers.length && servers.every(isOut) ? servers.map((m) => m.name) : []
}

/** A last fetch that is well: ok, or current, morzer's word for "the newest document is the one applied already". */
export const fetchWell = (outcome: string) => outcome === 'ok' || outcome === 'current'

export const needsAttention = (m: Machine) => ['warn', 'bad'].includes(verdict(m))

/**
 * What it did with its newest document, and when: "applied 4 minutes ago", "sent 2 minutes ago, not applied yet",
 * "refused 1 hour ago: unmanageable". The service's own word where no time says more: none published, sync off.
 */
export function documentLine(m: Machine, now?: number, short = false): string {
    const s = m.sync
    const serial = m.serial ?? 0
    if (!serial || !s?.enabled) return m.document
    const when = (at?: number | null) => (at ? ago(at, now, short) : t.doc.unknown)
    if (s.applied && s.applied.serial >= serial) return t.doc.applied(when(s.applied.at))
    if (s.refused && s.refused.serial >= serial)
        return t.doc.refused(when(s.refused.at), s.refused.why ?? s.refused.step ?? t.doc.noReason)
    const fetch = s.fetch && !fetchWell(s.fetch) ? `, ${t.doc.lastFetch(s.fetch)}` : ''
    if (!m.published_at) return t.doc.pendingSince + fetch
    return (short ? t.doc.pendingShort : t.doc.pending)(when(m.published_at)) + fetch
}

/** "2 min", "90 s", "1 h": a sync interval. */
export function every(seconds: number): string {
    if (seconds < 120) return `${seconds} s`
    if (seconds < 7200) return `${Math.round(seconds / 60)} min`
    return `${Math.round(seconds / 3600)} h`
}

/** How often it fetches its document: its row's interval where it says, else morzer's default. */
export const pollsEvery = (m: Machine) => (m.sync?.interval ? t.polls(every(m.sync.interval)) : t.pollsDefault)

/** "4 min ago" as its figure and its unit, for a tile: [4, 'min ago']; [6, 'h ago']; [3, 'days ago']. */
export function agoParts(at: number, now = Date.now() / 1000): [number, string] {
    const s = Math.max(0, now - at)
    const w = t.when
    if (s < 60) return [Math.floor(s), w.s]
    if (s < 3600) return [Math.floor(s / 60), w.min]
    if (s < 86400) return [Math.floor(s / 3600), w.h]
    const d = Math.floor(s / 86400)
    return [d, d === 1 ? w.day : w.days]
}

/** "4 min ago", "6 h ago": a time in a line, short. */
export const agoText = (at: number, now?: number) => agoParts(at, now).join(' ')

/** Its health: a tone, a word, the line under it, and what that line's tooltip says where it has one. */
export type Health = {tone: 'ok' | 'warn' | 'bad' | 'info' | 'unknown'; word: string; detail?: string; tip?: string}

/**
 * Its health in a word, for the list's cell and the page's tile: plain when well; the worst of what is wrong
 * otherwise, red for what stops it (no fresh row, or one from a newer morzer than the manager's, burnt, document
 * refused, down), amber for what wants a look, blue for what passes (an update under way, or its row written
 * mid-update), as the Release tile draws an update that runs. Removed in the draft, what Publish does instead: a cover
 * app uninstalled has no row left to read.
 */
export function healthOf(m: Machine, now?: number): Health {
    const h = t.health
    if (m.removed) return {tone: 'unknown', word: m.kind === 'app' && !m.seen ? h.uninstalled : h.removed}
    if (!m.joined) return {tone: 'unknown', word: h.notJoined, detail: h.notJoinedDetail}
    if (!m.seen)
        return m.newer
            ? {tone: 'bad', word: h.newer, detail: h.newerDetail(m.newer)}
            : {tone: 'bad', word: h.noRow, detail: h.noRowDetail}
    if (m.stale)
        return {tone: 'bad', word: m.seen_at ? h.staleFor(agoParts(m.seen_at, now).join(' ')) : h.stale, detail: m.seen}
    if (m.burnt) return {tone: 'bad', word: h.burnt, detail: h.burntDetail}
    if (m.document_state === 'bad') return {tone: 'bad', word: h.refused, detail: m.document}
    if (m.updating)
        return {
            tone: 'info',
            word: h.busy.update ?? h.busyOther,
            detail: documentLine(m, now, true),
            tip: h.updatingTip(m.updating),
        }
    const busy = busyWord(m)
    if (busy) {
        const doing = busy.toLowerCase()
        return {tone: 'info', word: busy, detail: h.busyDetail(doing), tip: h.busyTip(doing)}
    }
    const counted = m.services != null && m.running != null
    if (counted && (m.running ?? 0) < (m.services ?? 0))
        return {tone: 'bad', word: h.running(m.running ?? 0, m.services ?? 0), detail: h.someDown}
    if (m.down) return {tone: 'bad', word: h.down, detail: m.health}
    if (m.relay?.burnt_for?.length) return {tone: 'warn', word: h.burntFor(m.relay.burnt_for.join(', '))}
    if ((m.cert_days ?? CERT_WARN) < CERT_WARN) return {tone: 'warn', word: h.cert(m.cert_days ?? 0)}
    if (m.document_state === 'pending') return {tone: 'warn', word: h.waiting, detail: documentLine(m, now)}
    if (m.problems?.length) return {tone: 'warn', word: h.problem, detail: m.problems.join(' · ')}
    return {tone: 'ok', word: h.healthy, detail: counted ? h.allRunning(m.running ?? 0, m.services ?? 0) : undefined}
}
