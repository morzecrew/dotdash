import type {Deployment} from '@/features/apply/api'
import type {Check} from '@/features/checks/api'
import type {Group} from '@/features/devices/api'
import {channelOf, COVER_APPS, shownName, type Machine} from '@/features/machines/api'
import {healthOf, verdict} from '@/features/machines/health'
import type {SlowOf} from '@/shared/slow'

/** Its own release setting, where its kind has one: a version, "hold", or null for its kind's. */
export const ownRelease = (m: Machine): string | null => ('release' in m.settings ? (m.settings.release ?? null) : null)

/**
 * The servers no device reaches itself, their group's direct off (or the network's, the group's unset): only their
 * relays' paths are devices', so a tally of paths through leaves theirs out.
 */
export const indirect = (groups: Group[], networkDirect: boolean) =>
    new Set(groups.filter((g) => !(g.direct ?? networkDirect)).flatMap((g) => g.servers))

/** The paths devices take of these machines, as the canaries last found them: ok, off, or failed Nx. */
export const devicePaths = (machines: Machine[], skip: Set<string>) =>
    machines.filter((m) => !skip.has(m.name)).flatMap((m) => Object.values(m.paths ?? {}))

/** The fleet in numbers: what the Overview's tiles count; skip, the servers devices don't reach themselves. */
export function fleet(all: Machine[], checks: Check[], skip = new Set<string>()) {
    // A cover app is its host's, never counted as a machine: a down one shows among what needs you (attention).
    const machines = all.filter((m) => m.kind !== 'app')
    const joined = machines.filter((m) => m.joined)
    const relays = machines.filter((m) => m.kind === 'relay')
    const paths = devicePaths(machines, skip)
    return {
        machines: machines.length,
        healthy: joined.filter((m) => verdict(m) === 'ok').length,
        joined: joined.length,
        bad: joined.filter((m) => verdict(m) === 'bad').length,
        relays: relays.length,
        relaysLive: relays.filter((m) => m.joined && !m.burnt && !m.down).length,
        relaysBurnt: relays.filter((m) => m.burnt).length,
        // Every path devices take of a server or relay as the canaries last found it: ok, off, or failed Nx.
        paths: paths.length,
        through: paths.filter((p) => p === 'ok').length,
        failing: checks.filter((c) => c.state === 'fail').length,
        warnings: checks.filter((c) => c.state === 'warning').length,
    }
}

/**
 * The paths the canaries last read over their own slow lines, each held to its canary's line for that target or the
 * default: the Overview's latency tile, as the fleet's median has no one line to compare against.
 */
export const overSlow = (machines: Machine[], slow: SlowOf) =>
    machines
        .filter((m) => m.kind === 'canary')
        .flatMap((c) =>
            Object.entries(c.readings ?? {}).flatMap(([target, r]) =>
                Object.values(r.latency_ms ?? {}).filter((ms) => ms > slow(c.name, target)),
            ),
        ).length

/** A share as a whole percentage, or null when there is nothing to share. */
export const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : null)

export type Attention = {
    key: string
    tone: 'bad' | 'warn'
    title: string
    detail?: string
    machine?: string
    /** The machines it names. */
    machines?: string[]
}

/** What wants looking at, worst first: machines gone wrong or worth a look, then checks failing. */
export function attention(machines: Machine[], checks: Check[]): Attention[] {
    const fromMachines = machines.flatMap((m): Attention[] => {
        const v = verdict(m)
        if (v !== 'bad' && v !== 'warn') return []
        const health = healthOf(m)
        const lines = [
            ...(m.document_state === 'bad' ? [m.document] : []),
            ...(m.problems ?? []),
            ...(m.warnings ?? []),
        ]
        return [
            {
                key: `m:${m.name}`,
                tone: v,
                title: shownName(m),
                detail: lines[0] ?? [health.word, health.detail].filter(Boolean).join(': '),
                machine: m.name,
                machines: [m.name],
            },
        ]
    })
    const fromChecks = checks
        .filter((c) => c.state === 'fail')
        .map((c): Attention => ({key: `c:${c.key}`, tone: 'bad', title: c.title, detail: c.said, machines: c.machines}))
    const rank = (a: Attention) => (a.tone === 'bad' ? 0 : 1)
    return [...fromMachines, ...fromChecks].sort((a, b) => rank(a) - rank(b))
}

/** Machines by the release they run, most first: "0.26.0 · 4". */
export function releases(machines: Machine[]): [string, number][] {
    const counts = new Map<string, number>()
    for (const m of machines) if (m.release) counts.set(m.release, (counts.get(m.release) ?? 0) + 1)
    return [...counts].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))
}

/** Releases staged on machines that don't run them yet: each version and how many wait for it. */
export function staged(machines: Machine[]): [string, number][] {
    return releases(machines.filter((m) => m.staged && m.staged !== m.release).map((m) => ({...m, release: m.staged})))
}

/** The newest deployment that went out by Publish or auto-apply: when the network last changed. */
export const lastPublish = (deployments: Deployment[]) => deployments.find((d) => d.cause !== 'renewal')

/** How many of a deployment's machines applied their document, of those it went to. */
export function pickedUp(d: Deployment) {
    const sent = d.machines.filter((m) => m.state !== 'failed')
    return {applied: sent.filter((m) => m.state === 'applied').length, of: sent.length}
}

export const KINDS = ['server', 'relay', 'canary'] as const
export type Kind = (typeof KINDS)[number]
/** A line of Settings › Updates that Update now moves: dotdash's kinds, and the cover apps, on dotdash-utils' releases. */
export type Line = Kind | 'app'

/**
 * The machines of kinds, dotdash's by default: the cover apps' releases are dotdash-utils', counted apart; acme-dns
 * follows dotdash-utils' own, which its page offers.
 */
const released = (machines: Machine[], kinds: readonly string[] = KINDS) =>
    machines.filter((m) => kinds.includes(m.kind))

/** Each kind's hour, fixed in its update timer: nothing in the API says it. */
export const SCHEDULE: Record<Kind, string> = {server: '02:00', relay: '04:00', canary: '06:00'}
// acme-dns's and the cover apps' hours, before and after the canaries' (core.join.SCHEDULES): dotdash-utils' releases.
export const HOURS = {...SCHEDULE, utility: '05:00', app: '06:30'}
export {KIND_ICON} from '@/shared/ui/MachineTag'

/** Releases in their order: "0.9.0" before "0.10.0". */
export const byVersion = (a: string, b: string) => a.localeCompare(b, 'en', {numeric: true})

type NetworkReleases = {
    channels?: Record<string, {newest?: {version: string} | null} | undefined>
}

/** Each kind's newest on its channel, where it was read: the cover apps', any product's, as they share one release. */
export const newestOf = (network: NetworkReleases, kind: string) =>
    (kind === 'app' ? COVER_APPS : [kind])
        .map((k) => network.channels?.[k]?.newest?.version)
        .filter((v): v is string => !!v)
        .sort(byVersion)
        .at(-1) ?? null

/**
 * Each release's shade in a VersionBar, its segment's and its swatch's alike: the newest the machines' channels offer
 * in the accent, older ones in neutral steps (old1 to old3), the nearer the newest the stronger.
 */
export function shades(all: Machine[], network: NetworkReleases, kinds: readonly string[] = KINDS) {
    const machines = released(all, kinds)
    const newest = machines
        .map((m) => newestOf(network, m.kind))
        .filter((v): v is string => !!v)
        .sort(byVersion)
        .at(-1)
    const older = [...new Set(machines.flatMap((m) => (m.release && m.release !== newest ? [m.release] : [])))].sort(
        (a, b) => byVersion(b, a),
    )
    return (version: string) => (version === newest ? 'accent' : `old${Math.min(older.indexOf(version) + 1, 3)}`)
}

/**
 * What is out: the newest release any of kinds' channels offers (dotdash's, or the cover apps'), and how many joined
 * machines of those kinds run something older than their own channel's. Null before a channel was read.
 */
export function outRelease(network: NetworkReleases, all: Machine[], kinds: readonly string[] = KINDS) {
    const machines = released(all, kinds)
    const versions = kinds.map((k) => newestOf(network, k)).filter((v): v is string => !!v)
    const version = versions.sort(byVersion).at(-1)
    if (!version) return null
    const behind = machines.filter((m) => {
        const newest = newestOf(network, channelOf(m))
        return m.joined && !!m.release && !!newest && byVersion(m.release, newest) < 0
    }).length
    return {version, behind}
}

type HoldReleases = {hold_updates?: boolean | null} & Partial<Record<`${Line}_release`, string | null>>

/** Whether a machine stays where it is: by its own release, its line's, or every update held. */
export const held = (m: Machine, network: HoldReleases) =>
    !!network.hold_updates ||
    ownRelease(m) === 'hold' ||
    ([...KINDS, 'app'].includes(m.kind) && network[`${m.kind as Line}_release`] === 'hold')

/** Machines of kinds (dotdash's) by the release they run, most first, then newest: each version with its machines. */
export function byRelease(machines: Machine[], kinds: readonly string[] = KINDS): [string, Machine[]][] {
    const out = new Map<string, Machine[]>()
    for (const m of released(machines, kinds)) if (m.release) out.set(m.release, [...(out.get(m.release) ?? []), m])
    return [...out].sort((a, b) => b[1].length - a[1].length || byVersion(b[0], a[0]))
}
