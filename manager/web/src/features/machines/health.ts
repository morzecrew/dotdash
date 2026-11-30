import type {Machine} from './api'

export type Verdict = 'ok' | 'warn' | 'bad' | 'idle'

/** Certificates closer to their end than this are amber, as the design has it. */
export const CERT_WARN = 14

/**
 * One word for a machine, for its dot and the page's counts: bad when burnt, down or its document refused; warn
 * when stale, waiting for a document, near its certificate's end or its facts unread; idle before it joins.
 */
export function verdict(m: Machine): Verdict {
    if (!m.joined) return 'idle'
    if (m.burnt || m.down || m.document_state === 'bad') return 'bad'
    if (m.stale || m.document_state === 'pending' || (m.cert_days ?? CERT_WARN) < CERT_WARN || m.problems?.length)
        return 'warn'
    return 'ok'
}

/** A path as its canaries found it: `ok`, `off`, or `failed 2x`. */
export const pathTone = (state: string) => (state === 'ok' ? 'success' : state === 'off' ? 'danger' : 'warning')
