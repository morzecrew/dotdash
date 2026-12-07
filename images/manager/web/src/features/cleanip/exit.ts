import type {Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

/**
 * A server's exit as three sources say it: CleanIP (the operator's key) its purity score and what it looks like,
 * proxycheck.io (asked by the server itself, exit-title's score) and ipapi.is (the operator's key) what they detect it
 * to be. One figure: CleanIP's score, else proxycheck's risk.
 */
type Server = Schemas['ServerNode']
export type Tone = 'warn' | 'bad' | undefined

const t = en.exit

/** A score's tone by CleanIP's grade: plain A+ to B, amber C, red D and F. */
export const gradeTone = (grade?: string | null): Tone =>
    grade?.startsWith('C') ? 'warn' : grade && /^[DF]/.test(grade) ? 'bad' : undefined

/** proxycheck's risk, as the score it stands in for: amber over 25, red over 50. */
export const riskTone = (risk: number): Tone => (risk > 50 ? 'bad' : risk > 25 ? 'warn' : undefined)

/** The exit's one figure: CleanIP's purity score, else proxycheck's risk; null when neither has a word. */
export function figure(s: Server): {label: string; value: number; tone: Tone; tip: string} | null {
    const c = s.exit_check
    if (c?.score != null)
        return {label: t.purity, value: c.score, tone: gradeTone(c.grade), tip: t.purityTip(c.grade ?? null)}
    const risk = s.exit_score?.risk
    return risk == null ? null : {label: t.risk, value: risk, tone: riskTone(risk), tip: t.riskTip}
}

/**
 * The exit as a title: its country's flag, as the lookups place the address (CleanIP's, else ipapi.is's), and its
 * IPv4; without either, as the server's facts give it.
 */
export function exitTitle(s: Server): string | null {
    const cc = s.exit_check?.country_code ?? s.exit_ipapi?.country_code
    if (!s.exit_ip || !cc || !/^[A-Za-z]{2}$/.test(cc)) return s.exit ?? null
    const flag = String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
    return `${flag} ${s.exit_ip}`
}

/** Lines in their order: the group's -0 first, then -b1, -b2…, IPv6 lines last. */
export const lineOrder = (a: string, b: string) => {
    const rank = (tag: string) => (tag.startsWith('ipv6') ? 2 : /-b\d+$/.test(tag) ? 1 : 0)
    const n = (tag: string) => Number(/-b(\d+)$/.exec(tag)?.[1] ?? 0)
    return rank(a) - rank(b) || n(a) - n(b) || a.localeCompare(b)
}

/**
 * The line the exit was found through: under failover the first line up, under fastest the quickest; none under
 * balance, whose lines share the traffic, or with none up. IPv4 lines only: the exit is an IPv4.
 */
export function exitLine(s: Server): string | null {
    const up = Object.entries(s.upstreams ?? {}).filter(([tag, u]) => u.alive && !tag.startsWith('ipv6'))
    const mode = s.upstream_mode ?? 'failover'
    if (!up.length || mode === 'balance') return null
    if (mode === 'fastest')
        return up.reduce((a, b) => ((b[1].delay_ms ?? Infinity) < (a[1].delay_ms ?? Infinity) ? b : a))[0]
    return up.map(([tag]) => tag).sort(lineOrder)[0] ?? null
}

const word = (label?: string | null) => label?.replace(/ IP$/, '') || null
// ipapi.is's company type, lower-case: "isp" reads ISP, "hosting" Hosting.
const cap = (w?: string | null) =>
    !w ? null : w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)

/** What it looks like, its origin and its network's kind, each one word; looks amber as a datacenter. */
export function facts(s: Server) {
    const c = s.exit_check
    return {
        looks: word(c?.usage_label),
        looksWarn: c?.usage === 'datacenter',
        origin: word(c?.origin_label),
        network: c?.as_type_label ?? cap(s.exit_ipapi?.company_type) ?? s.exit_score?.type ?? null,
    }
}

/** Who owns it, under its address: "AS64511 · Example Hosting", and the hostname ipapi.is reads back. */
export function owner(s: Server): {name: string | null; hostname: string | null} {
    const c = s.exit_check
    const name = [c?.asn != null && `AS${c.asn}`, c?.as_name ?? s.exit_ipapi?.company].filter(Boolean).join(' · ')
    return {name: name || null, hostname: s.exit_ipapi?.hostname ?? null}
}

export type Source = 'cleanip' | 'proxycheck' | 'ipapi'
export type Flag = 'vpn' | 'proxy' | 'tor' | 'abuser'
export const FLAGS: Flag[] = ['vpn', 'proxy', 'tor', 'abuser']
/** One source's word: yes, no, or null where it doesn't check it. */
type Word = boolean | null

/** Each source that has a word on the exit, and its word on each flag. */
export function seenAs(s: Server): {sources: Source[]; words: Record<Source, Record<Flag, Word>>; vpn: string | null} {
    const c = s.exit_check
    const p = s.exit_score
    const i = s.exit_ipapi
    const b = (v?: boolean | null): Word => (typeof v === 'boolean' ? v : null)
    const words: Record<Source, Record<Flag, Word>> = {
        cleanip: {vpn: b(c?.vpn), proxy: b(c?.proxy), tor: b(c?.tor), abuser: null},
        proxycheck: {vpn: b(p?.vpn), proxy: b(p?.proxy), tor: null, abuser: null},
        ipapi: {vpn: b(i?.vpn), proxy: b(i?.proxy), tor: b(i?.tor), abuser: b(i?.abuser)},
    }
    const sources = (['cleanip', 'proxycheck', 'ipapi'] as const).filter((k) => FLAGS.some((f) => words[k][f] != null))
    return {sources, words, vpn: i?.vpn ? (i.vpn_service ?? null) : null}
}

/** The flags some source says yes to, each with how many say so of those that check it. */
export function flagged(s: Server): {flag: Flag; yes: number; of: number}[] {
    const {sources, words} = seenAs(s)
    return FLAGS.flatMap((flag) => {
        const checks = sources.filter((k) => words[k][flag] != null)
        const yes = checks.filter((k) => words[k][flag]).length
        return yes ? [{flag, yes, of: checks.length}] : []
    })
}

/** What it is seen as, in one line: "Seen as a VPN (Example VPN) by all 3, Tor by 1 of 2"; null when clean. */
export function seenLine(s: Server): string | null {
    const flags = flagged(s)
    if (!flags.length) return null
    const {vpn} = seenAs(s)
    const parts = flags.map(({flag, yes, of}) =>
        t.by(flag === 'vpn' && vpn ? `${t.a.vpn} (${vpn})` : t.a[flag], yes, of),
    )
    return t.seen(parts.join(', '))
}

/** The share of its network seen in abuse, by ipapi.is, from elevated up: amber; null while lower. */
export function abuse(s: Server): string | null {
    const i = s.exit_ipapi
    if (i?.abuser_score == null || !/^(elevated|high|very high)$/i.test(i.abuser_level ?? '')) return null
    return t.abuse(i.abuser_score * 100, (i.abuser_level ?? '').toLowerCase())
}
