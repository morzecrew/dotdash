/**
 * Routes that answer without a session: the vault's, and how a session starts, rotates and ends. A 401 from one of
 * them is a refusal (a wrong passphrase, a wrong code), never a session to refresh.
 */
const OPEN =
    /^\/api\/(status|setup|unlock|auth\/(passkey|passkey\/options|totp|recovery-code|recovery\/start|recovery\/finish|refresh|logout))$/
/** The route guards' session probe: refreshed like any call, but the guard redirects by itself. */
export const PROBE = '/api/auth/factors'

/**
 * How long a request may go unanswered before it fails, so a hung connection (a half-dead SSH tunnel, a front that
 * holds it) surfaces as an error the page can retry instead of a spinner until a reload. Reads answer from memory: a
 * read that takes 30 s is a dead connection. A write may wait on the bucket (60 s a call) and morzer (120 s a call).
 */
export const READ_MS = 30_000
// ponytail: one budget for every write; per-route budgets if a large fleet's Publish ever needs longer.
export const WRITE_MS = 600_000

/** `fetch` that gives up after `ms`, and still when its own signal aborts (React Query cancelling it). */
export function timedFetch(input: Request | string, init: RequestInit = {}, ms = READ_MS): Promise<Response> {
    const own = init.signal ?? (input instanceof Request ? input.signal : undefined)
    const signal = own ? AbortSignal.any([own, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms)
    return fetch(input, {...init, signal})
}

const budget = (request: Request) => (request.method === 'GET' || request.method === 'HEAD' ? READ_MS : WRITE_MS)

let refreshing: Promise<boolean> | null = null

/** A Web Lock across tabs; without one (jsdom), this tab alone. */
async function withRefreshLock(task: () => Promise<boolean>): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.locks) return task()
    return await navigator.locks.request('ddm-auth-refresh', task)
}

/**
 * One refresh at a time, in this tab and in all of them: the refresh cookie rotates on use, and a second tab
 * refreshing with the spent one would end the session (the service revokes a reused token's whole family).
 *
 * `true`: the session is alive, retry. `false`: sign in again. A transient failure is thrown.
 */
function refreshSession(): Promise<boolean> {
    refreshing ??= withRefreshLock(async () => {
        // Another tab may have refreshed while this one waited for the lock.
        if ((await timedFetch(PROBE)).ok) return true
        const res = await timedFetch('/api/auth/refresh', {method: 'POST'})
        if (res.ok) return true
        if (res.status === 429 || res.status >= 500) throw new Error(`Session refresh failed: ${res.status}`)
        return false
    }).finally(() => {
        refreshing = null
    })
    return refreshing
}

function goTo(path: string) {
    if (window.location.pathname !== path) window.location.replace(path)
}

/**
 * `fetch` for the API client, within READ_MS or WRITE_MS. A 503 `manager.locked` goes to Unlock. A 401 refreshes the session once and retries
 * the request once; a session that cannot be refreshed goes to Sign in.
 */
export async function authFetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname
    // A body can be read once: keep a copy for the retry.
    const retry = OPEN.test(path) ? null : request.clone()
    const res = await timedFetch(request, {}, budget(request))
    if (res.status === 503 && res.headers.get('X-Error-Code') === 'manager.locked') {
        goTo('/unlock')
        return res
    }
    if (res.status !== 401 || !retry) return res

    if (await refreshSession()) return timedFetch(retry, {}, budget(retry))
    if (path !== PROBE) goTo('/sign-in')
    return res
}
