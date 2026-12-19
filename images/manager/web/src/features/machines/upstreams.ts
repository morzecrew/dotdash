/**
 * A server's upstreams secret, line by line, as the xray image reads it: `[name=<name>] [group=<group>] [warm=<n>] |
 * <url>`, the URL alone, or the URL with its tags after it; blank and "#" lines skipped. The Install dialog's rows,
 * and back to lines. The image is the last word: this reads a line into its fields and says why one doesn't read.
 */

export const WAYS = ['socks5', 'socks5+tls', 'http', 'https', 'wireguard', 'openvpn', 'direct'] as const
export type Way = (typeof WAYS)[number]

export type Upstream = {
    name: string
    way: Way
    // As the line gives it: '' the default group, 'ipv6' IPv6 destinations alone, 'upstream,ipv6' both.
    group: string
    // A proxy's connections kept ready: '' for none, or 1 to 16.
    warm: string
    // A proxy's host:port, or a WireGuard exit's endpoint.
    address: string
    user: string
    password: string
    // WireGuard's private key, its peer's public key and the tunnel's address; its other query keys as they came.
    privateKey: string
    publicKey: string
    tunnel: string
    extra: string
    // OpenVPN's config, as the openvpn-line task prints it.
    config: string
}

export type Problem = {line: number; why: string}

export const blank = (): Upstream => ({
    name: '',
    way: 'socks5',
    group: '',
    warm: '',
    address: '',
    user: '',
    password: '',
    privateKey: '',
    publicKey: '',
    tunnel: '',
    extra: '',
    config: '',
})

export const isProxy = (way: Way) => way !== 'wireguard' && way !== 'openvpn' && way !== 'direct'

export const hasIpv6 = (r: Upstream) => r.group.split(',').includes('ipv6')

/** The group with ipv6 in or out: 'ipv6' alone from the default group, '' back to it. */
export const withIpv6 = (r: Upstream, on: boolean) => {
    const rest = r.group.split(',').filter((g) => g && g !== 'ipv6')
    return (on ? [...rest, 'ipv6'] : rest).join(',')
}

const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/
const GROUP = /^[a-z][a-z0-9]{0,15}$/
const HOST_PORT = /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/
const TAGS = ['name', 'group', 'warm']
const WIREGUARD_KEYS = ['address', 'mtu', 'publickey', 'presharedkey', 'allowedips', 'keepalive']

const words = (s: string) => s.split(/\s+/).filter(Boolean)
const cut = (s: string, sep: string): [string, string | undefined] => {
    const i = s.indexOf(sep)
    return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + sep.length)]
}

/** The rows the text holds, in order, or each line that doesn't read and why. */
export function parse(text: string): {rows: Upstream[]} | {problems: Problem[]} {
    const rows: Upstream[] = []
    const problems: Problem[] = []
    const names = new Map<string, number>()
    for (const [i, raw] of text.split('\n').entries()) {
        const s = raw.trim()
        if (!s || s.startsWith('#')) continue
        const got = read(s)
        const first = typeof got === 'string' ? undefined : names.get(got.name)
        if (typeof got === 'string') problems.push({line: i + 1, why: got})
        else if (first) problems.push({line: i + 1, why: `name=${got.name} again, first on line ${first}`})
        else {
            if (got.name) names.set(got.name, i + 1)
            rows.push(got)
        }
    }
    return problems.length ? {problems} : {rows}
}

/** One line each, `name=<n> [group=ipv6] [warm=<n>] | <url>`, as the upstreams secret takes them. */
export const serialize = (rows: Upstream[]) => rows.map(write).join('\n')

function write(r: Upstream): string {
    const t = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.trim()])) as Upstream
    const tags = [
        t.name && `name=${t.name}`,
        t.group && `group=${t.group}`,
        isProxy(t.way) && t.warm && `warm=${t.warm}`,
    ].filter(Boolean)
    const url =
        t.way === 'direct'
            ? 'direct'
            : t.way === 'openvpn'
              ? `openvpn://${t.config}`
              : t.way === 'wireguard'
                ? `wireguard://${encodeURIComponent(t.privateKey)}@${t.address}?` +
                  [
                      t.publicKey && `publickey=${encodeURIComponent(t.publicKey)}`,
                      t.tunnel && `address=${encodeURIComponent(t.tunnel)}`,
                      t.extra,
                  ]
                      .filter(Boolean)
                      .join('&')
                : `${t.way}://${t.user || t.password ? `${t.user}:${t.password}@` : ''}${t.address}`
    return tags.length ? `${tags.join(' ')} | ${url}` : url
}

/** One non-blank line into its row, or why it doesn't read. Never quotes the URL, which may hold a login. */
function read(s: string): Upstream | string {
    let [url = '', ...tags] = words(s)
    const [first, value] = cut(url, '=')
    if (url.startsWith('|') || (value !== undefined && TAGS.includes(first))) {
        const [before, after = ''] = cut(s, '|')
        const rest = words(after)
        if (rest.length !== 1) return 'tags before the URL end in a | and the URL'
        url = rest[0] ?? ''
        tags = words(before)
    }
    const r = blank()
    const seen = new Set<string>()
    for (const tag of tags) {
        const [k, v] = cut(tag, '=')
        if (v === undefined || !TAGS.includes(k) || seen.has(k))
            return 'the tags are name=, group= and warm=, each at most once'
        seen.add(k)
        if (k === 'name' && !NAME.test(v)) return 'a name is 1 to 32 lowercase letters, digits and dashes'
        const groups = v.split(',')
        if (k === 'group' && (!groups.every((g) => GROUP.test(g)) || new Set(groups).size < groups.length))
            return 'a group is lowercase letters and digits, such as ipv6, each once'
        if (k === 'warm' && !(/^\d{1,2}$/.test(v) && +v >= 1 && +v <= 16))
            return 'warm= is the connections kept ready, 1 to 16'
        r[k as 'name' | 'group' | 'warm'] = v
    }
    if (url === 'direct') r.way = 'direct'
    else {
        const [scheme, rest] = cut(url, '://')
        if (rest === undefined || !(scheme === 'socks' || (WAYS as readonly string[]).includes(scheme)))
            return 'it is no way out: socks5://, socks5+tls://, http://, https://, wireguard://, openvpn:// or direct'
        r.way = scheme === 'socks' ? 'socks5' : (scheme as Way)
        const why = isProxy(r.way) ? proxy(r, rest) : r.way === 'wireguard' ? wireguard(r, rest) : openvpn(r, rest)
        if (why) return why
    }
    if (r.warm && !isProxy(r.way)) return 'warm= is for a SOCKS5 or an HTTP proxy alone'
    return r
}

function proxy(r: Upstream, rest: string): string | undefined {
    const at = rest.lastIndexOf('@')
    if (at >= 0) {
        // The user up to the first colon; the password the rest, colons and @ included.
        const [user, password = ''] = cut(rest.slice(0, at), ':')
        if (!user || !password) return 'before the @ is no user:password'
        r.user = user
        r.password = password
    }
    r.address = rest.slice(at + 1)
    return hostPort(r.address, at >= 0)
}

function hostPort(address: string, login: boolean): string | undefined {
    const m = HOST_PORT.exec(address)
    const port = Number(m?.[2])
    if (!m || port < 1 || port > 65535) return 'the address is no host:port, with an IPv6 host in brackets'
    // As the image: "user:pass" that lost its "@host:port" reads as a host with no dot.
    if (!login && !address.startsWith('[') && !m[1]?.includes('.'))
        return 'a host with no dot and no login reads as a user:password that lost its @host:port'
}

function wireguard(r: Upstream, rest: string): string | undefined {
    const [body = ''] = cut(rest, '#')
    const [authority, query = ''] = cut(body, '?')
    const auth = authority.replace(/\/$/, '')
    const at = auth.lastIndexOf('@')
    const seen = new Set<string>()
    const extra: string[] = []
    try {
        r.privateKey = decodeURIComponent(auth.slice(0, Math.max(at, 0)))
        r.address = auth.slice(at + 1)
        for (const kv of query.split('&').filter(Boolean)) {
            const [key, v = ''] = cut(kv, '=')
            const k = key.toLowerCase()
            if (!WIREGUARD_KEYS.includes(k) || seen.has(k))
                return 'a wireguard:// URL takes address, mtu, publickey, presharedkey, allowedips and keepalive, each once'
            seen.add(k)
            if (k === 'publickey') r.publicKey = decodeURIComponent(v)
            else if (k === 'address') r.tunnel = decodeURIComponent(v)
            else extra.push(`${k}=${v}`)
        }
    } catch {
        return 'a wireguard:// URL whose values are not percent-encoded correctly'
    }
    r.extra = extra.join('&')
    if (at < 0 || !r.privateKey || !r.publicKey || !r.tunnel)
        return 'a wireguard:// URL holds its private key, an @, its endpoint, publickey= and address='
    return hostPort(r.address, true)
}

function openvpn(r: Upstream, rest: string): string | undefined {
    r.config = rest
    if (!/^[A-Za-z0-9+/=_-]+$/.test(rest)) return 'an openvpn:// line holds the config the openvpn-line task prints'
}
