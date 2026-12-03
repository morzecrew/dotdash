import {describe, expect, it} from 'vitest'

import {readRestoreFile} from './RestoreForm'

describe('readRestoreFile', () => {
    const snapshot = {format: 'dotdash-manager/snapshot/1', at: 1, reason: 'asked', key: 'a2V5', network: 'bmV0'}
    it('takes a snapshot by its format, and a kit’s network as any object', () => {
        expect(readRestoreFile(JSON.stringify(snapshot), 'snapshot')).toEqual({snapshot})
        expect(readRestoreFile('{"draft": {}}', 'kit')).toEqual({network: {draft: {}}})
    })
    it('says why a file is neither', () => {
        expect(readRestoreFile('{"draft": {}}', 'snapshot')).toBe(
            'Not a snapshot: its format is not dotdash-manager/snapshot/1.',
        )
        for (const bad of ['not json', '[1]', 'null']) expect(readRestoreFile(bad, 'kit')).toBe('Not a JSON file.')
    })
})
