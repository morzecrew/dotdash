import type {NetworkView} from '@/features/network/api'
import {en} from '@/shared/i18n/en'

import {editMachine, type Machine, type Settings} from './api'

export type Channel = NonNullable<NetworkView['channels']>[string]

/** Releases compared part by part, as numbers: 0.10.0 comes after 0.9.1. */
export function compareVersions(a: string, b: string): number {
    const pa = a.split(/[.+-]/).map((p) => Number.parseInt(p, 10) || 0)
    const pb = b.split(/[.+-]/).map((p) => Number.parseInt(p, 10) || 0)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] ?? 0) - (pb[i] ?? 0)
        if (d) return Math.sign(d)
    }
    return 0
}

/**
 * The release Update offers a machine, where it came from, and whether it rolls back by itself (null: not known);
 * from its channel, whether it installs unattended too; and the data generation it leaves (0 or unset: none declared).
 */
export type Offer = {
    version: string
    from: 'staged' | 'channel'
    rollbackSafe: boolean | null
    unattended?: boolean
    produces?: number
}

/**
 * What Update installs on a joined machine: the newer of the release its channel staged on it and the channel's newest
 * the manager read, either above what it runs; none while its release is not known, or once the draft removed it.
 */
export function updateOffer(m: Machine, channel?: Channel | null): Offer | null {
    if (!m.joined || m.removed || m.kind === 'client' || !m.release) return null
    // An update under way counts as done: Update offers only what is newer than where it goes.
    const run = m.updating && compareVersions(m.updating, m.release) > 0 ? m.updating : m.release
    const staged: Offer | null =
        m.staged && compareVersions(m.staged, run) > 0
            ? {
                  version: m.staged,
                  from: 'staged',
                  rollbackSafe: m.staged_rollback_safe ?? null,
                  produces: m.staged_produces ?? 0,
              }
            : null
    const newest = channel?.newest
    const fresh: Offer | null =
        newest && channel.state !== 'unknown' && compareVersions(newest.version, run) > 0
            ? {
                  version: newest.version,
                  from: 'channel',
                  rollbackSafe: newest.rollback_safe,
                  unattended: newest.unattended,
                  produces: newest.database_schema_produces,
              }
            : null
    if (staged && fresh) return compareVersions(fresh.version, staged.version) > 0 ? fresh : staged
    return staged ?? fresh
}

/** Whether its morzer is 0.21 or later, which takes a document naming its release (app/apply.py takes_release). */
export function takesRelease(morzer?: string | null): boolean {
    const [, major = '', minor = ''] = /^(\d+)\.(\d+)\./.exec(morzer ?? '') ?? []
    return major !== '' && (Number(major) > 0 || Number(minor) >= 21)
}

/**
 * Whether the offer leaves its app's data at a later generation than the release m runs reads (its schema_max; not read:
 * the first), which morzer's gate leaves to you (app/releases.py needs).
 */
export function raises(m: Machine, offer: Offer): boolean {
    // 0: its release declares no max, which morzer from 0.27 takes to read none.
    // ponytail: morzer lets one declaring database: none read any; no release here moves from none to a schema.
    const reads = m.schema_max ?? 1
    return (offer.produces ?? 0) > reads
}

/** Why an update goes by ticket, not through the document. */
export type TicketWhy = 'needsYou' | 'generation' | 'morzer' | 'syncOff' | 'notAllowed' | 'held'

/**
 * Why a machine's update to the offer takes a ticket, or null when its document can name it (RFC 0068): a release that
 * needs you first, or one leaving its data at a later generation than m's reads, fails morzer's gate; an older morzer,
 * a sync switched off or a sync.allow_release it last refused by takes no named release; and while every release is
 * held, its document names the hold.
 */
export function ticketWhy(m: Machine, offer: Offer, held: boolean): TicketWhy | null {
    if (offer.rollbackSafe === false || offer.unattended === false) return 'needsYou'
    if (raises(m, offer)) return 'generation'
    if (!takesRelease(m.morzer)) return 'morzer'
    if (m.sync?.enabled === false) return 'syncOff'
    if (m.sync?.release?.state === 'refused' && m.sync.release.why === 'not-allowed') return 'notAllowed'
    if (held) return 'held'
    return null
}

/** "within a minute of Publish", "within 15 min of Publish": by its sync interval, 15 minutes when unset. */
export function within(m: Machine): string {
    const every = m.sync?.interval ?? 900
    return every <= 60 ? en.network.update.withinMinute : en.network.update.withinMinutes(Math.round(every / 60))
}

/** Whether its settings take a release of its own: a server's, a relay's and a canary's. */
export const canOwn = (m: Machine) => 'release' in m.settings

/** Each machine's own release set to version in the draft: after Publish it installs it at its next sync, then stays. */
export async function nameRelease(machines: Machine[], version: string | null) {
    for (const m of machines.filter(canOwn))
        await editMachine(m.name, {settings: {...m.settings, release: version} as Settings})
}

/** The hour its update timer installs releases by itself, in UTC, by kind (core/join.py SCHEDULES). */
export const TIMER: Record<string, string> = {
    server: '02:00',
    relay: '04:00',
    utility: '05:00',
    canary: '06:00',
    app: '06:30',
}

/** A release's notes: acme-dns's and the cover apps' are dotdash-utils'. */
export const releaseNotes = (version: string, kind?: string) =>
    `https://github.com/morzecrew/${kind === 'utility' || kind === 'app' ? 'dotdash-utils' : 'dotdash'}/releases/tag/v${version}`
