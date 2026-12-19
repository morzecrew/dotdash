import {describe, expect, it} from 'vitest'

import {blank, parse, serialize, withIpv6, type Upstream} from './upstreams'

const rows = (text: string) => {
    const got = parse(text)
    if (!('rows' in got)) throw new Error(JSON.stringify(got.problems))
    return got.rows
}

describe('upstreams lines', () => {
    it('reads each way out into its row and writes it back the same', () => {
        const text = [
            'name=isp-a warm=4 | socks5://alice:secret@203.0.113.7:1080',
            'name=isp-t | socks5+tls://alice:secret@proxy.example.net:1443',
            'name=plain | http://203.0.113.9:3128',
            'name=isp-b | https://bob:secret@proxy.example.net:443',
            'name=home group=upstream,ipv6 | wireguard://oIpc%2Bx%3D@198.51.100.4:51820?publickey=n9B5%2Fy%3D&address=10.34.0.3%2F32&allowedips=0.0.0.0%2F0&keepalive=25',
            'name=vpn | openvpn://H4sIAAAAAAACA0vOyUzNK-HlSkktUygpzePl',
            'name=own | direct',
            'socks5://carol:secret@203.0.113.8:1080',
        ].join('\n')
        expect(serialize(rows(text))).toBe(text)
        const [proxy, , , , wg, vpn, own] = rows(text)
        expect(proxy).toMatchObject({way: 'socks5', user: 'alice', password: 'secret', warm: '4'})
        expect(wg).toMatchObject({
            way: 'wireguard',
            address: '198.51.100.4:51820',
            privateKey: 'oIpc+x=',
            publicKey: 'n9B5/y=',
            tunnel: '10.34.0.3/32',
            extra: 'allowedips=0.0.0.0%2F0&keepalive=25',
        })
        expect(vpn).toMatchObject({way: 'openvpn', config: 'H4sIAAAAAAACA0vOyUzNK-HlSkktUygpzePl'})
        expect(own).toMatchObject({way: 'direct', name: 'own', address: ''})
    })

    it('reads tags before or after the URL, and writes them before', () => {
        const before = 'name=a group=ipv6 warm=2 | socks5://u:p@203.0.113.7:1080'
        expect(serialize(rows('socks5://u:p@203.0.113.7:1080 name=a group=ipv6 warm=2'))).toBe(before)
        expect(serialize(rows('name=a group=ipv6 warm=2|socks5://u:p@203.0.113.7:1080'))).toBe(before)
        expect(serialize(rows('| socks5://u:p@203.0.113.7:1080'))).toBe('socks5://u:p@203.0.113.7:1080')
        expect(serialize(rows('socks://u:p@203.0.113.7:1080'))).toBe('socks5://u:p@203.0.113.7:1080')
    })

    it('keeps a password holding colons and @, and an IPv6 host in brackets', () => {
        const [r] = rows('name=a6 group=ipv6 | socks5://alice:p:a@ss@[2001:db8::7]:1080')
        expect(r).toMatchObject({user: 'alice', password: 'p:a@ss', address: '[2001:db8::7]:1080', group: 'ipv6'})
        expect(serialize([r as Upstream])).toBe('name=a6 group=ipv6 | socks5://alice:p:a@ss@[2001:db8::7]:1080')
    })

    it('skips blank and # lines, and counts them in a problem’s line', () => {
        expect(rows('\n# a comment\n   \nname=own | direct\n')).toHaveLength(1)
        expect(parse('# one\n\nsocks5:/alice:p@203.0.113.7:1080')).toEqual({
            problems: [
                {
                    line: 3,
                    why: 'it is no way out: socks5://, socks5+tls://, http://, https://, wireguard://, openvpn:// or direct',
                },
            ],
        })
    })

    it('says why a line does not read, never quoting its URL', () => {
        const why = (line: string) => {
            const got = parse(line)
            return 'problems' in got ? got.problems[0]?.why : undefined
        }
        expect(why('name=a warm=4 | wireguard://k%3D@198.51.100.4:51820?publickey=p&address=10.0.0.2%2F32')).toBe(
            'warm= is for a SOCKS5 or an HTTP proxy alone',
        )
        expect(why('name=a warm=4 | direct')).toBe('warm= is for a SOCKS5 or an HTTP proxy alone')
        expect(why('name=a warm=17 | socks5://u:p@203.0.113.7:1080')).toBe(
            'warm= is the connections kept ready, 1 to 16',
        )
        expect(why('name=A | direct')).toBe('a name is 1 to 32 lowercase letters, digits and dashes')
        expect(why('name=a socks5://u:p@203.0.113.7:1080')).toBe('tags before the URL end in a | and the URL')
        expect(why('socks5://u:p@203.0.113.7')).toBe('the address is no host:port, with an IPv6 host in brackets')
        expect(why('socks5://alice:1234')).toBe(
            'a host with no dot and no login reads as a user:password that lost its @host:port',
        )
        expect(why('wireguard://k@198.51.100.4:51820?publickey=p')).toBe(
            'a wireguard:// URL holds its private key, an @, its endpoint, publickey= and address=',
        )
        expect(why('wireguard://k@198.51.100.4:51820?dns=1.1.1.1')).toContain('takes address, mtu')
        expect(parse('name=a | direct\nname=a | socks5://u:p@203.0.113.7:1080')).toEqual({
            problems: [{line: 2, why: 'name=a again, first on line 1'}],
        })
    })

    it('writes a row as its fields stand, and moves ipv6 in and out of its group', () => {
        const r = {...blank(), name: 'isp-a', address: ' 203.0.113.7:1080 ', user: 'u', password: 'p', warm: '3'}
        expect(serialize([r, {...r, name: 'w', way: 'wireguard', warm: '3', privateKey: 'k', publicKey: 'p'}])).toBe(
            'name=isp-a warm=3 | socks5://u:p@203.0.113.7:1080\nname=w | wireguard://k@203.0.113.7:1080?publickey=p',
        )
        expect(withIpv6({...r, group: ''}, true)).toBe('ipv6')
        expect(withIpv6({...r, group: 'upstream'}, true)).toBe('upstream,ipv6')
        expect(withIpv6({...r, group: 'ipv6'}, false)).toBe('')
    })
})
