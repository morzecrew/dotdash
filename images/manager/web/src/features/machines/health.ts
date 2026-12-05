import type {Tone} from '@morze/ui'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'

import type {Machine} from './api'

const t = en.machines

export type Verdict = 'ok' | 'warn' | 'bad' | 'idle'

/** Certificates closer to their end than this are amber, as the design has it. */
export const CERT_WARN = 14

/**
 * One word for a machine, for its dot and the page's counts: bad when burnt, down or its document refused; warn
 * when burnt for some pools alone, stale, waiting for a document, near its certificate's end or its facts unread;
 * idle before it joins.
 */
export function verdict(m: Machine): Verdict {
    if (!m.joined) return 'idle'
    if (m.burnt || m.down || m.document_state === 'bad') return 'bad'
    if (
        m.relay?.burnt_for?.length ||
        m.stale ||
        m.document_state === 'pending' ||
        (m.cert_days ?? CERT_WARN) < CERT_WARN ||
        m.problems?.length
    )
        return 'warn'
    return 'ok'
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

export type Health = {tone: 'ok' | 'warn' | 'bad' | 'unknown'; word: string; detail?: string}

/**
 * Its health in a word, for the list's cell and the page's tile: plain when well; the worst of what is wrong
 * otherwise, red for what stops it (no fresh row, or one from a newer morzer than the manager's, burnt, document
 * refused), amber for what wants a look.
 */
export function healthOf(m: Machine, now?: number): Health {
    const h = t.health
    if (!m.joined) return {tone: 'unknown', word: h.notJoined, detail: h.notJoinedDetail}
    if (!m.seen)
        return m.newer
            ? {tone: 'bad', word: h.newer, detail: h.newerDetail(m.newer)}
            : {tone: 'bad', word: h.noRow, detail: h.noRowDetail}
    if (m.stale)
        return {tone: 'bad', word: m.seen_at ? h.staleFor(agoParts(m.seen_at, now).join(' ')) : h.stale, detail: m.seen}
    if (m.burnt) return {tone: 'bad', word: h.burnt, detail: h.burntDetail}
    if (m.document_state === 'bad') return {tone: 'bad', word: h.refused, detail: m.document}
    const counted = m.services != null && m.running != null
    if (counted && (m.running ?? 0) < (m.services ?? 0))
        return {tone: 'warn', word: h.running(m.running ?? 0, m.services ?? 0), detail: h.someDown}
    if (m.relay?.burnt_for?.length) return {tone: 'warn', word: h.burntFor(m.relay.burnt_for.join(', '))}
    if ((m.cert_days ?? CERT_WARN) < CERT_WARN) return {tone: 'warn', word: h.cert(m.cert_days ?? 0)}
    if (m.document_state === 'pending') return {tone: 'warn', word: h.waiting, detail: m.document}
    if (m.problems?.length) return {tone: 'warn', word: h.problem, detail: m.problems.join(' · ')}
    if (m.down) return {tone: 'warn', word: h.down, detail: m.health}
    return {tone: 'ok', word: h.healthy, detail: counted ? h.allRunning(m.running ?? 0, m.services ?? 0) : undefined}
}

/** Its fleet row's word on it, short: "5/5 up", "stale", "not joined"; and its tone. */
export function healthWord(m: Machine): {text: string; tone?: Tone} {
    const h = t.healthWords
    if (!m.joined) return {text: h.notJoined}
    if (!m.seen) return {text: h.noRow, tone: 'danger'}
    if (m.stale) return {text: h.stale, tone: 'danger'}
    if (m.services == null || m.running == null) return {text: h.unchecked, tone: m.down ? 'danger' : undefined}
    return {text: h.up(m.running, m.services), tone: m.down ? 'danger' : undefined}
}
