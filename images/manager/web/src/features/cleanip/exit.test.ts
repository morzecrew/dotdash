import {describe, expect, it} from 'vitest'

import type {Schemas} from '@/shared/api/client'

import {abuse, exitLine, exitTitle, facts, figure, flagged, gradeTone, owner, seenAs, seenLine} from './exit'

type Server = Schemas['ServerNode']

const server = (over: Partial<Server> = {}): Server => ({
    name: 'a1',
    group: 'a',
    facts: true,
    burnt: false,
    exit: '203.0.113.7',
    exit_ip: '203.0.113.7',
    upstreams: {
        'upstream-0': {alive: false},
        'upstream-b1': {alive: true, delay_ms: 120},
        'upstream-b2': {alive: true, delay_ms: 40},
        'ipv6-0': {alive: true, delay_ms: 10},
    },
    ...over,
})

const check = {
    ip: '203.0.113.7',
    at: 1,
    score: 38,
    grade: 'D',
    usage: 'datacenter',
    usage_label: 'Datacenter IP',
    origin: 'broadcast',
    origin_label: 'Broadcast IP',
    asn: 64511,
    as_name: 'Example Hosting',
    as_type_label: 'Hosting',
    proxy: false,
    vpn: true,
    tor: null,
}
const ipapi = {
    ip: '203.0.113.7',
    at: 1,
    hostname: 'vps7.example.com',
    vpn: true,
    vpn_service: 'Example VPN',
    proxy: false,
    tor: false,
    abuser: false,
    company: 'Example Hosting',
    company_type: 'hosting',
    abuser_score: 0.0117,
    abuser_level: 'Elevated',
}

describe('the exit', () => {
    it('leaves through failover’s first line up, fastest’s quickest, none under balance; IPv4 lines only', () => {
        expect(exitLine(server())).toBe('upstream-b1')
        expect(exitLine(server({upstream_mode: 'fastest'}))).toBe('upstream-b2')
        expect(exitLine(server({upstream_mode: 'balance'}))).toBeNull()
        expect(exitLine(server({upstreams: {'ipv6-0': {alive: true}}}))).toBeNull()
    })

    it('gives one figure, CleanIP’s score toned by its grade, else proxycheck’s risk', () => {
        expect([gradeTone('A+'), gradeTone('B'), gradeTone('C'), gradeTone('D'), gradeTone('F')]).toEqual([
            undefined,
            undefined,
            'warn',
            'bad',
            'bad',
        ])
        expect(figure(server({exit_check: check, exit_score: {risk: 12}}))).toMatchObject({
            label: 'Purity',
            value: 38,
            tone: 'bad',
        })
        expect(figure(server({exit_score: {risk: 66}}))).toMatchObject({label: 'Proxy risk', value: 66, tone: 'bad'})
        expect(figure(server())).toBeNull()
    })

    it('says its facts as words and who owns it', () => {
        expect(facts(server({exit_check: check}))).toEqual({
            looks: 'Datacenter',
            looksWarn: true,
            origin: 'Broadcast',
            network: 'Hosting',
        })
        expect(facts(server({exit_ipapi: ipapi})).network).toBe('Hosting')
        expect(owner(server({exit_check: check, exit_ipapi: ipapi}))).toEqual({
            name: 'AS64511 · Example Hosting',
            hostname: 'vps7.example.com',
        })
    })

    it('says who sees it as what: a source that doesn’t check a flag has no word on it', () => {
        const s = server({exit_check: check, exit_score: {risk: 12, vpn: true, proxy: false}, exit_ipapi: ipapi})
        const {sources, words, vpn} = seenAs(s)
        expect(sources).toEqual(['cleanip', 'proxycheck', 'ipapi'])
        expect([words.cleanip.tor, words.proxycheck.tor, words.ipapi.abuser]).toEqual([null, null, false])
        expect(vpn).toBe('Example VPN')
        expect(flagged(s)).toEqual([{flag: 'vpn', yes: 3, of: 3}])
        expect(seenLine(s)).toBe('Seen as a VPN (Example VPN) by all 3')
        expect(seenLine(server({exit_score: {vpn: false, proxy: false}}))).toBeNull()
        expect(seenAs(server()).sources).toEqual([])
    })

    it('takes its flag from where the lookups place it, the server’s own only without them', () => {
        expect(exitTitle(server({exit: 'X 203.0.113.7', exit_check: {...check, country_code: 'de'}}))).toBe(
            '\u{1F1E9}\u{1F1EA} 203.0.113.7',
        )
        expect(exitTitle(server({exit: 'X 203.0.113.7', exit_ipapi: {...ipapi, country_code: 'AT'}}))).toBe(
            '\u{1F1E6}\u{1F1F9} 203.0.113.7',
        )
        expect(exitTitle(server({exit: 'X 203.0.113.7'}))).toBe('X 203.0.113.7')
    })

    it('says its network’s abuse from elevated up only', () => {
        expect(abuse(server({exit_ipapi: ipapi}))).toBe('Its network: 1.2% seen in abuse · elevated')
        expect(abuse(server({exit_ipapi: {...ipapi, abuser_level: 'Low'}}))).toBeNull()
    })
})
