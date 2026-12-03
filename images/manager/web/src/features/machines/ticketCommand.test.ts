import {describe, expect, it} from 'vitest'

import {ticketCommand} from './api'

describe('ticketCommand', () => {
    it('pipes the script through the way to the machine typed, and posts its output back', () => {
        expect(ticketCommand('http://localhost:8470/api/t/abc', ' ssh -p 2222 admin@203.0.113.7 sudo sh ')).toBe(
            'curl -fsS http://localhost:8470/api/t/abc/script | ssh -p 2222 admin@203.0.113.7 sudo sh | ' +
                'curl -sS --fail-with-body --data-binary @- http://localhost:8470/api/t/abc',
        )
    })
})
