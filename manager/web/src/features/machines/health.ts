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

export const needsAttention = (m: Machine) => ['warn', 'bad'].includes(verdict(m))

/** A path as its canaries found it: `ok`, `off`, or `failed 2x`. */
export const pathTone = (state: string) => (state === 'ok' ? 'success' : state === 'off' ? 'danger' : 'warning')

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
    const fetch = s.fetch && s.fetch !== 'ok' ? `, ${t.doc.lastFetch(s.fetch)}` : ''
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

/** Its fleet row's word on it, short: "5/5 up", "stale", "not joined"; and its tone. */
export function healthWord(m: Machine): {text: string; tone?: Tone} {
    const h = t.healthWords
    if (!m.joined) return {text: h.notJoined}
    if (!m.seen) return {text: h.noRow, tone: 'danger'}
    if (m.stale) return {text: h.stale, tone: 'danger'}
    if (m.services == null || m.running == null) return {text: h.unchecked, tone: m.down ? 'danger' : undefined}
    return {text: h.up(m.running, m.services), tone: m.down ? 'danger' : undefined}
}
