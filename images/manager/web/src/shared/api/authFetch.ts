/**
 * Routes that answer without a session: the vault's, and how a session starts, rotates and ends. A 401 from one of
 * them is a refusal (a wrong passphrase, a wrong code), never a session to refresh.
 */
const OPEN =
    /^\/api\/(status|setup|unlock|auth\/(passkey|passkey\/options|totp|recovery-code|recovery\/start|recovery\/finish|refresh|logout))$/
/** The route guards' session probe: refreshed like any call, but the guard redirects by itself. */
export const PROBE = '/api/auth/factors'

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
        if ((await fetch(PROBE)).ok) return true
        const res = await fetch('/api/auth/refresh', {method: 'POST'})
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
 * `fetch` for the API client. A 503 `manager.locked` goes to Unlock. A 401 refreshes the session once and retries
 * the request once; a session that cannot be refreshed goes to Sign in.
 */
export async function authFetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname
    // A body can be read once: keep a copy for the retry.
    const retry = OPEN.test(path) ? null : request.clone()
    const res = await fetch(request)
    if (res.status === 503 && res.headers.get('X-Error-Code') === 'manager.locked') {
        goTo('/unlock')
        return res
    }
    if (res.status !== 401 || !retry) return res

    if (await refreshSession()) return fetch(retry)
    if (path !== PROBE) goTo('/sign-in')
    return res
}
