import {describe, expect, it} from 'vitest'

import {axis, segments, slowest, standsOut, type Split} from './latency'

// The canvas's: probe-west → relay-1 → srv-a, xhttp 168 ms.
const relayed: Split = {
    canary: 'probe-west',
    target: 'relay-1',
    group: 'grp-a',
    path: 'xhttp',
    relay: 'relay-1',
    server: 'srv-a',
    line: 'upstream-0',
    latency: 168,
    first: 412,
    setup: 76,
    hop: {ms: 50},
    leg: {ms: 22, how: 'derived'},
    upstream: {ms: 96},
    fetch: 54,
    stands: ['upstream'],
}

describe('the latency inspector', () => {
    it('scales its bars past the largest figure, a tick every 100 ms', () => {
        expect(axis(412)).toEqual({domain: 450, ticks: [0, 100, 200, 300, 400]})
        expect(axis(340).domain).toBe(400)
        expect(axis(1900).ticks.at(-1)).toBe(2000)
    })

    it('draws the round trip by its parts, and the rest where all were measured and fall short', () => {
        expect(segments(relayed).map((s) => [s.kind, s.ms, s.about])).toEqual([
            ['hop', 50, false],
            ['leg', 22, true],
            ['up', 96, false],
        ])
        const straight = {...relayed, relay: null, leg: null, hop: {ms: 60}}
        expect(segments(straight).at(-1)).toEqual({kind: 'rest', ms: 12, about: true})
    })

    it('opens a row on its slowest path through', () => {
        expect(slowest({paths: {xhttp: true, reality: false}, latency_ms: {xhttp: 90, reality: 400}})).toBe('xhttp')
        expect(slowest({paths: {reality: false}})).toBeUndefined()
    })

    it('says what stands out, first match first, the slow line leading', () => {
        expect(standsOut(relayed, 300)).toEqual([
            {
                head: 'The upstream line is most of it: 96 of 168 ms.',
                more: 'That is upstream-0’s own delay to the site; nothing to fix on our side.',
            },
        ])
        const slow = standsOut({...relayed, stands: ['setup', 'entry'], hop: {ms: 120, how: 'derived'}}, 150)
        expect(slow.map((l) => l.head)).toEqual([
            'Slow: most of it is the way to relay-1.',
            'New connections cost 3+ round trips: the relay may not keep its connection to the server.',
        ])
        expect(slow[0]?.tone).toBe('warn')
    })

    it('says what keeps a path from being split, and what would fix it', () => {
        const old: Split = {
            ...relayed,
            latency: 210,
            first: null,
            hop: null,
            stands: [],
            why: ['server_old', 'canary_old'],
            server_release: '0.28.0',
            canary_release: null,
        }
        expect(standsOut(old, 300)).toEqual([
            {
                head: 'Not split yet: srv-a runs 0.28.0, so its upstream delay is timed over HTTPS, about two round trips.',
                more: 'From 0.29 it is plain HTTP, one round trip: update srv-a and the split appears.',
            },
            expect.objectContaining({tone: 'clock', head: 'probe-west runs a release before 0.29.'}),
        ])
        expect(standsOut({...old, why: ['line_down']}, 300, '14:02')[0]?.head).toBe(
            'upstream-0 has no delay: down since 14:02.',
        )
        const apart: Split = {
            ...relayed,
            latency: 65,
            hop: {ms: 0},
            leg: null,
            upstream: {ms: 70},
            stands: [],
            why: ['apart'],
        }
        expect(standsOut(apart, 300)).toEqual([
            {
                head: 'Not split: its parts add up to 70 of 65 ms.',
                more: 'They were read minutes apart; the next readings will likely agree.',
            },
        ])
    })

    it('names the server, not the relay, when the way to it runs past a relay with no leg reported', () => {
        const straight = {...relayed, leg: null, hop: {ms: 72, how: 'derived' as const}, stands: ['entry' as const]}
        expect(standsOut(straight, 300)[0]?.head).toBe('Most of it is the way to srv-a: about 72 of 168 ms.')
    })
})
