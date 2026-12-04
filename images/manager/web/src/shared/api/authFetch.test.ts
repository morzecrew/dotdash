import {afterEach, describe, expect, it, vi} from 'vitest'

import {errorText} from './client'
import {timedFetch} from './authFetch'

/** A connection that never answers: it settles only when its signal aborts, as a real fetch does. */
const hung = (_: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
    })

afterEach(() => vi.unstubAllGlobals())

describe('timedFetch', () => {
    it('fails a request nothing answers, with a timeout the UI names', async () => {
        vi.stubGlobal('fetch', vi.fn(hung))
        const error = await timedFetch('/api/machines', {}, 20).catch((e: unknown) => e)
        expect((error as DOMException).name).toBe('TimeoutError')
        expect(errorText(error)).toMatch(/took too long/)
    })

    it('still stops when its own signal aborts first', async () => {
        vi.stubGlobal('fetch', vi.fn(hung))
        const own = new AbortController()
        const pending = timedFetch('/api/machines', {signal: own.signal}, 10_000).catch((e: unknown) => e)
        own.abort()
        expect(((await pending) as DOMException).name).toBe('AbortError')
    })
})
