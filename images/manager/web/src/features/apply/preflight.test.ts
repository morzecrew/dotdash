import {describe, expect, it} from 'vitest'

import type {MachineChanges} from './api'
import {preflight} from './preflight'

const m = (
    name: string,
    state: MachineChanges['state'],
    against: MachineChanges['against'] = null,
): MachineChanges => ({
    name,
    kind: 'server',
    state,
    against,
    changes: [],
})

describe('preflight', () => {
    it('reads each row from what Publish itself checks', () => {
        const p = preflight(
            [
                'no bucket and authority yet: set them up first',
                'no recovery kit yet: make one first',
                'a2 was taken over and waits for its facts: the documents rendered without them would leave it out',
                'something new the service says',
            ],
            [m('a1', 'first'), m('a2', 'waiting', 'reported'), m('r1', 'waiting')],
            'age1xyz',
        )
        expect(p).toEqual({
            authority: 'todo',
            kit: 'todo',
            facts: 'todo',
            takenOver: ['a2'],
            waiting: ['r1'],
            other: ['something new the service says'],
        })
    })

    it('is done when nothing blocks, and waits on a machine not taken over', () => {
        expect(preflight([], [m('r1', 'waiting', 'last')], 'age1xyz')).toMatchObject({
            authority: 'done',
            kit: 'done',
            facts: 'waiting',
            other: [],
        })
        expect(preflight([], [], null).kit).toBe('todo')
    })
})
